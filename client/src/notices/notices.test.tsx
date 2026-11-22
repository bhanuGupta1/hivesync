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
