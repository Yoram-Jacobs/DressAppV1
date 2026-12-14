import { dailySuggestionsStore, hasDailyProposalAccess } from '../dailySuggestionsStore';
import { api, userStore } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  api: {
    getDailyProposal: jest.fn(),
    generateDailyProposal: jest.fn(),
    actOnDailyProposal: jest.fn(),
    calendarStatus: jest.fn().mockResolvedValue({ connected: false }),
    listSimulatedNotifications: jest.fn().mockResolvedValue({ notifications: [] }),
    calendarUpcoming: jest.fn().mockResolvedValue({ events: [] }),
  },
  userStore: {
    get: jest.fn(),
  },
}));

describe('dailySuggestionsStore access for free users', () => {
  const freeUser = {
    id: 'user_free_1',
    subscription: {
      plan_type: 'free',
      tier: 'free',
      is_active: false,
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    dailySuggestionsStore.reset();
  });

  test('hasDailyProposalAccess allows authenticated free users and blocks unauthenticated users', () => {
    expect(hasDailyProposalAccess(null)).toBe(false);
    expect(hasDailyProposalAccess(undefined)).toBe(false);
    expect(hasDailyProposalAccess({})).toBe(false);
    expect(hasDailyProposalAccess(freeUser)).toBe(true);
  });

  test('prewarm fetches daily proposals for authenticated free users', async () => {
    const mockProp = {
      id: 'prop_free_1',
      date: '2026-12-15',
      title: 'Casual Layers',
      items: [{ id: 'item_1', role: 'top', name: 'T-shirt' }],
    };
    userStore.get.mockReturnValue(freeUser);
    api.getDailyProposal.mockResolvedValueOnce(mockProp);

    const state = await dailySuggestionsStore.prewarm({ force: true });

    expect(api.getDailyProposal).toHaveBeenCalledTimes(1);
    expect(state.dailyProposal).toEqual(mockProp);
    expect(state.proposals).toEqual([mockProp]);
  });

  test('generate and act call backend endpoints for authenticated free users', async () => {
    const generated = {
      id: 'prop_free_2',
      date: '2026-12-15',
      items: [{ id: 'item_2', role: 'outerwear', name: 'Jacket' }],
    };
    const worn = { ...generated, worn: true };

    userStore.get.mockReturnValue(freeUser);
    api.generateDailyProposal.mockResolvedValueOnce(generated);
    api.actOnDailyProposal.mockResolvedValueOnce(worn);

    const genRes = await dailySuggestionsStore.generate(true, 'daily', '2026-12-15');
    expect(api.generateDailyProposal).toHaveBeenCalledWith(true, 'daily', '2026-12-15');
    expect(genRes).toEqual(generated);

    const actRes = await dailySuggestionsStore.act('wear', 'prop_free_2', '2026-12-15');
    expect(api.actOnDailyProposal).toHaveBeenCalledWith('wear', 'prop_free_2', '2026-12-15');
    expect(actRes).toEqual(worn);
    expect(dailySuggestionsStore.getSnapshot().dailyProposal).toEqual(worn);
  });
});
