import type { NoticeDto, OrchardDto, SessionDto, UserDto } from '@hivesync/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../api/http';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { deleteLocalDb } from '../data/localDb';

const grant: UserDto = {
  id: 'u-grant',
  email: 'grant@tepukegold.test',
  name: 'Grant Lee',
  role: 'orchardManager',
  businessId: '64a0000000000000000000b2',
  businessName: 'Te Puke Gold Orchards',
  onboardedAt: '2026-10-20T00:00:00.000Z',
};
const aroha: UserDto = {
  ...grant,
  id: 'u-aroha',
  email: 'aroha@kauri.test',
  name: 'Aroha Ngata',
  role: 'beekeeper',
  businessId: '64a0000000000000000000b1',
  businessName: 'Kauri Pollination Ltd',
};
const ORCHARD = '64b000000000000000000001';
const BLOCK = '64b0000000000000000000a1';
const orchards: OrchardDto[] = [
  {
    id: ORCHARD,
    name: 'Number 3 Road',
    region: 'Te Puke',
    businessId: '64a0000000000000000000b2',
    businessName: 'Te Puke Gold Orchards',
    pollinators: [{ id: '64a0000000000000000000b1', name: 'Kauri Pollination Ltd' }],
    blocks: [{ id: BLOCK, code: 'K1', name: 'Front pergola', variety: 'Gold3', hectares: 2.1 }],
  },
];
const plan = {
  blockId: BLOCK,
  product: 'Movento',
  plannedStart: '2026-12-01T06:00:00+13:00',
  plannedEnd: '2026-12-01T09:00:00+13:00',
  beePrecautions: 'Do not apply while bees are foraging',
};

function sentNotice(overrides: Partial<NoticeDto> = {}): NoticeDto {
  return {
    id: '64c000000000000000000001',
    orchardId: ORCHARD,
    orchardBusinessId: '64a0000000000000000000b2',
    recipientBusinessId: '64a0000000000000000000b1',
    state: 'published',
    current: plan,
    currentRevision: 1,
    revisions: [
      { ...plan, number: 1, publishedAt: '2026-11-20T00:00:00Z', publishedBy: 'u-grant' },
    ],
    acknowledgements: [],
    acknowledged: false,
    cancelledAt: null,
    history: [
      { type: 'published', at: '2026-11-20T00:00:00Z', userName: 'Grant Lee', revision: 1 },
    ],
    createdBy: 'u-grant',
    createdAt: '2026-11-20T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
    version: 2,
    ...overrides,
  };
}

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** Just enough of the notice API for the screens, holding notices in memory. */
function fakeApi(user: UserDto, notices: NoticeDto[] = []) {
  const state = { online: true, tooLate: false, notices };
  const fetchImpl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    if (!state.online) throw new TypeError('Failed to fetch');
    const method = init.method ?? 'GET';
    const path = String(url).replace('/api', '');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const find = () => state.notices.find((n) => path.startsWith(`/notices/${n.id}`))!;
    const replace = (next: NoticeDto) => {
      state.notices = state.notices.map((n) => (n.id === next.id ? next : n));
      return json(200, next);
    };

    if (path === '/auth/me') return json(200, { user, csrfToken: 'c' } satisfies SessionDto);
    if (path.startsWith('/placements')) return json(200, []);
    if (path === '/orchards') return json(200, orchards);
    if (method === 'GET' && path === '/notices') return json(200, state.notices);
    if (method === 'POST' && path === '/notices') {
      const { orchardId, recipientBusinessId, ...content } = body;
      const draft = sentNotice({
        id: '64c000000000000000000009',
        orchardId,
        recipientBusinessId,
        state: 'draft',
        current: content,
        currentRevision: null,
        revisions: [],
        history: [
          { type: 'created', at: '2026-11-20T00:00:00Z', userName: 'Grant Lee', revision: null },
        ],
        version: 1,
      });
      state.notices = [draft, ...state.notices];
      return json(201, draft);
    }
    if (method === 'POST' && path.endsWith('/publish')) {
      if (state.tooLate) {
        return json(422, {
          error: {
            code: 'notice_too_late',
            message: 'Spray notices must be sent at least 24 hours before spraying starts',
          },
        });
      }
      const n = find();
      return replace({ ...n, state: 'published', currentRevision: 1, version: n.version + 1 });
    }
    if (method === 'POST' && path.endsWith('/acknowledge')) {
      const n = find();
      return replace({
        ...n,
        acknowledged: true,
        acknowledgements: [
          {
            revision: body.revision,
            userId: user.id,
            userName: user.name,
            at: '2026-11-21T00:00:00Z',
          },
        ],
      });
    }
    return json(404, { error: { code: 'not_found', message: 'Not found' } });
  });
  return { client: new HttpClient('/api', fetchImpl as typeof fetch), state };
}

function renderAt(client: HttpClient, path: string) {
  return render(
    <AuthProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

beforeEach(async () => {
  await deleteLocalDb(grant.id);
  await deleteLocalDb(aroha.id);
});

describe('Spray notices', () => {
  it('lets a manager save a draft and then send it to the beekeepers', async () => {
    const user = userEvent.setup();
    const { client, state } = fakeApi(grant);
    renderAt(client, '/notices/new');

    await user.selectOptions(await screen.findByLabelText('Block being sprayed'), BLOCK);
    expect(screen.getByLabelText('Pollination business to tell')).toHaveValue('64a0000000000000000000b1');
    await user.type(screen.getByLabelText('Product'), 'Movento');
    fireEvent.change(screen.getByLabelText('Spraying starts'), {
