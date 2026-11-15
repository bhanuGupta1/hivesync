import type { OrchardDto, PlacementDto, SessionDto, UserDto } from '@hivesync/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../api/http';
import { AppRoutes } from '../App';
import { AuthProvider } from '../auth/AuthContext';
import { deleteLocalDb } from '../data/localDb';
import { PlacementStore } from '../data/PlacementStore';

const aroha: UserDto = {
  id: 'u-aroha',
  email: 'aroha@kauri.test',
  name: 'Aroha Ngata',
  role: 'beekeeper',
  businessId: 'b-kauri',
  businessName: 'Kauri Pollination Ltd',
  onboardedAt: '2026-10-20T00:00:00.000Z',
};
const orchards: OrchardDto[] = [
  {
    id: '64b000000000000000000001',
    name: 'Number 3 Road',
    region: 'Te Puke',
    businessId: 'b-tpg',
    businessName: 'Te Puke Gold Orchards',
    pollinators: [{ id: 'b-kauri', name: 'Kauri Pollination Ltd' }],
    blocks: [
      {
        id: '64b0000000000000000000a1',
        code: 'K1',
        name: 'Front pergola',
        variety: 'Gold3',
        hectares: 2.1,
      },
    ],
  },
];
const k1: PlacementDto = {
  id: '11111111-1111-4111-8111-111111111111',
  orchardId: orchards[0]!.id,
  blockId: orchards[0]!.blocks[0]!.id,
  pollinatorBusinessId: 'b-kauri',
  hiveCount: 12,
  placedOn: '2026-10-25',
  removeBy: '2026-12-07',
  collectedOn: null,
  notes: '',
  version: 1,
  createdBy: 'u-aroha',
  updatedBy: 'u-aroha',
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  deletedAt: null,
};

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** The API as seen by Aroha; `online` switches every request between answering and failing. */
function fakeApi() {
  const state = {
    online: true,
    server: [k1],
    /** When set, the next PUT waits for this before answering (a request still in flight). */
    holdPut: null as Promise<void> | null,
    writes: [] as { method: string; path: string; key: string | null }[],
  };
  const fetchImpl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    if (!state.online) throw new TypeError('Failed to fetch');
    const method = init.method ?? 'GET';
    const path = String(url).replace('/api', '');
    if (method === 'GET' && path === '/auth/me')
      return json(200, { user: aroha, csrfToken: 'c' } satisfies SessionDto);
    if (method === 'GET' && path.startsWith('/placements')) return json(200, state.server);
    if (method === 'GET' && path === '/orchards') return json(200, orchards);
    const key = (init.headers as Record<string, string>)['Idempotency-Key'] ?? null;
    state.writes.push({ method, path, key });
    if (method === 'PUT') {
      const hold = state.holdPut;
      state.holdPut = null;
      if (hold) await hold;
      const body = JSON.parse(String(init.body));
      return json(201, {
        ...k1,
        ...body,
        id: path.split('/').pop(),
        version: 1,
        hiveCount: body.hiveCount,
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

let online = true;
beforeEach(async () => {
  await deleteLocalDb(aroha.id);
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => {
  online = true;
});

describe('Hives', () => {
  it('lists placements from the server with their block, orchard and hive count', async () => {
    const { client } = fakeApi();
    renderAt(client, '/hives');
    const card = await screen.findByRole('link', { name: /K1 · Number 3 Road/ });
    expect(within(card).getByText('Synced')).toBeInTheDocument();
    expect(card).toHaveTextContent('12 hives');
  });

  it('saves a placement made offline on the phone, then sends it once back online', async () => {
    const user = userEvent.setup();
    const { client, state } = fakeApi();
    renderAt(client, '/hives');
    await screen.findByRole('link', { name: /K1 · Number 3 Road/ });

    state.online = false;
    online = false;
    window.dispatchEvent(new Event('offline'));
    await user.click(screen.getByRole('link', { name: /Add placement/ }));
    await user.selectOptions(await screen.findByLabelText('Orchard'), orchards[0]!.id);
    await user.selectOptions(screen.getByLabelText('Block'), orchards[0]!.blocks[0]!.id);
    await user.clear(screen.getByLabelText('Number of hives'));
    await user.type(screen.getByLabelText('Number of hives'), '6');
    await user.type(screen.getByLabelText('Remove by'), '2026-12-20');
    await user.click(screen.getByRole('button', { name: 'Save placement' }));

    expect(await screen.findByText('Saved on this phone')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent(
      'Offline · 1 change saved on this phone',
    );
    expect(state.writes).toHaveLength(0);

    state.online = true;
    online = true;
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByText('Synced')).toBeInTheDocument();
    expect(state.writes).toEqual([
      { method: 'PUT', path: expect.stringMatching(/^\/placements\//), key: expect.any(String) },
    ]);
  });

  it('keeps the form and says so when the phone cannot store the placement', async () => {
    const user = userEvent.setup();
    const { client } = fakeApi();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(PlacementStore.prototype, 'create').mockRejectedValue(
      new DOMException('Storage is full', 'QuotaExceededError'),
    );
    renderAt(client, '/hives/new');
    await user.selectOptions(await screen.findByLabelText('Orchard'), orchards[0]!.id);
    await user.selectOptions(screen.getByLabelText('Block'), orchards[0]!.blocks[0]!.id);
    await user.type(screen.getByLabelText('Remove by'), '2026-12-20');
    await user.click(screen.getByRole('button', { name: 'Save placement' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("This phone couldn't save that");
    expect(screen.getByRole('button', { name: 'Save placement' })).toBeEnabled();
    expect(screen.getByLabelText('Remove by')).toHaveValue('2026-12-20');
  });

  it("refuses to save over a colleague's change that arrived while the form was open", async () => {
    const user = userEvent.setup();
    const { client, state } = fakeApi();
    renderAt(client, `/hives/${k1.id}/edit`);
    const count = await screen.findByLabelText('Number of hives');

    // A colleague set 18 hives; the next refresh (here, the app regaining focus) brings it in.
    state.server = [{ ...k1, hiveCount: 18, version: 2 }];
    window.dispatchEvent(new Event('focus'));
    await new Promise((r) => setTimeout(r, 100));

    await user.clear(count);
    await user.type(count, '14');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'changed this placement while you were editing',
    );
    expect(state.writes).toHaveLength(0);
  });

  it('sends a placement saved while another one is still syncing', async () => {
    const user = userEvent.setup();
    const { client, state } = fakeApi();
    let release: () => void = () => {};
    state.holdPut = new Promise<void>((resolve) => (release = resolve));
    renderAt(client, '/hives');
    await screen.findByRole('link', { name: /K1 · Number 3 Road/ });

    const add = async (hives: string) => {
      await user.click(screen.getByRole('link', { name: /Add placement/ }));
      await user.selectOptions(await screen.findByLabelText('Orchard'), orchards[0]!.id);
      await user.selectOptions(screen.getByLabelText('Block'), orchards[0]!.blocks[0]!.id);
      await user.clear(screen.getByLabelText('Number of hives'));
      await user.type(screen.getByLabelText('Number of hives'), hives);
      await user.type(screen.getByLabelText('Remove by'), '2026-12-20');
      await user.click(screen.getByRole('button', { name: 'Save placement' }));
      await user.click(await screen.findByRole('link', { name: '← All hives' }));
    };
    await add('3');
    // The first create is now in flight; the second is saved during that sync.
    await vi.waitFor(() => expect(state.writes).toHaveLength(1));
    await add('4');
    release();

    await vi.waitFor(() => expect(state.writes).toHaveLength(2), { timeout: 3000 });
  });

  it('shows the field a validation problem belongs to', async () => {
    const user = userEvent.setup();
    const { client } = fakeApi();
    renderAt(client, '/hives/new');
    await user.selectOptions(await screen.findByLabelText('Orchard'), orchards[0]!.id);
    await user.selectOptions(screen.getByLabelText('Block'), orchards[0]!.blocks[0]!.id);
    await user.type(screen.getByLabelText('Remove by'), '2020-01-01');
    await user.click(screen.getByRole('button', { name: 'Save placement' }));
    expect(screen.getByLabelText('Remove by')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Remove by')).toHaveFocus();
    expect(
      await screen.findByText('Remove-by date cannot be before the placed date'),
    ).toBeInTheDocument();
  });
});
