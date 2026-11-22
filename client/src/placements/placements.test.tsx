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

