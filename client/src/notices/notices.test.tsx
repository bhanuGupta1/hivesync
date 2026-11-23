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
  const state = { online: true, tooLate: false, notices, notListed: [] as NoticeDto[] };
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
    if (method === 'GET' && path.startsWith('/notices/')) {
      const one = [...state.notices, ...state.notListed].find((n) => path === `/notices/${n.id}`);
      return one
        ? json(200, one)
        : json(404, { error: { code: 'not_found', message: 'Not found' } });
    }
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
    expect(screen.getByLabelText('Pollination business to tell')).toHaveValue(
      '64a0000000000000000000b1',
    );
    await user.type(screen.getByLabelText('Product'), 'Movento');
    fireEvent.change(screen.getByLabelText('Spraying starts'), {
      target: { value: '2026-12-01T06:00' },
    });
    fireEvent.change(screen.getByLabelText('Spraying finishes'), {
      target: { value: '2026-12-01T09:00' },
    });
    await user.type(screen.getByLabelText('Bee precautions'), 'Do not apply while bees forage');
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));

    expect(await screen.findByText('Draft, not sent')).toBeInTheDocument();
    // Spray times are New Zealand times, whatever zone the device is in.
    expect(state.notices[0]!.current.plannedStart).toBe('2026-12-01T06:00:00+13:00');

    await user.click(screen.getByRole('button', { name: 'Send to beekeepers' }));
    expect(await screen.findByText('Not acknowledged yet')).toBeInTheDocument();
    expect(screen.getByText(/hasn't acknowledged revision 1 yet/)).toBeInTheDocument();
  });

  it('points at the start time when a notice fails the validation it can check itself', async () => {
    const user = userEvent.setup();
    const { client } = fakeApi(grant);
    renderAt(client, '/notices/new');
    await user.selectOptions(await screen.findByLabelText('Block being sprayed'), BLOCK);
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(screen.getByLabelText('Product')).toHaveFocus();
    expect(screen.getByText('Enter when spraying starts')).toBeInTheDocument();
  });

  it("shows the server's 24-hour rule when sending is too late", async () => {
    const user = userEvent.setup();
    const draft = sentNotice({ state: 'draft', currentRevision: null, revisions: [], version: 1 });
    const { client, state } = fakeApi(grant, [draft]);
    state.tooLate = true;
    renderAt(client, `/notices/${draft.id}`);
    await user.click(await screen.findByRole('button', { name: 'Send to beekeepers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 24 hours before');
    expect(screen.getByText('Draft, not sent')).toBeInTheDocument();
  });

  it('lets a beekeeper acknowledge a notice that needs it', async () => {
    const user = userEvent.setup();
    const { client } = fakeApi(aroha, [sentNotice()]);
    renderAt(client, '/notices');

    const group = await screen.findByRole('region', { name: /Needs your acknowledgement/ });
    await user.click(within(group).getByRole('link', { name: /K1 · Number 3 Road/ }));
    await user.click(await screen.findByRole('button', { name: 'Acknowledge' }));
    expect(await screen.findByText(/Acknowledged by Aroha Ngata/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument();
  });

  it('shows a beekeeper what changed in a revised plan', async () => {
    const revised = sentNotice({
      current: { ...plan, product: 'Sivanto Prime' },
      currentRevision: 2,
      revisions: [
        { ...plan, number: 1, publishedAt: '2026-11-20T00:00:00Z', publishedBy: 'u-grant' },
        {
          ...plan,
          product: 'Sivanto Prime',
          number: 2,
          publishedAt: '2026-11-21T00:00:00Z',
          publishedBy: 'u-grant',
        },
      ],
    });
    const { client } = fakeApi(aroha, [revised]);
    renderAt(client, `/notices/${revised.id}`);

    const changes = await screen.findByRole('region', { name: 'Changed since revision 1' });
    const row = within(changes).getByRole('row', { name: /Product/ });
    expect(row).toHaveTextContent('Movento');
    expect(row).toHaveTextContent('Sivanto Prime');
    expect(within(changes).queryByRole('row', { name: /Starts/ })).not.toBeInTheDocument();
  });

  it('opens a notice that is not in the downloaded list by fetching it', async () => {
    const older = sentNotice({ id: '64c000000000000000000077' });
    const { client, state } = fakeApi(aroha, []);
    state.notListed = [older];
    renderAt(client, `/notices/${older.id}`);
    expect(await screen.findByRole('button', { name: 'Acknowledge' })).toBeInTheDocument();
  });

  it('says a notice is not available when the server does not have it', async () => {
    const { client } = fakeApi(aroha, []);
    renderAt(client, '/notices/64c000000000000000000088');
    expect(await screen.findByText('Spray notice not found')).toBeInTheDocument();
  });

  it('keeps the last downloaded notices readable offline, saying when they were checked', async () => {
    const { client, state } = fakeApi(aroha, [sentNotice()]);
    const first = renderAt(client, '/notices');
    await screen.findByRole('link', { name: /K1 · Number 3 Road/ });
    first.unmount();

    state.online = false;
    renderAt(client, '/notices');
    expect(await screen.findByText(/Offline · last checked/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /K1 · Number 3 Road/ })).toBeInTheDocument();
  });
});
