import { dailySuggestionsStore, hasDailyProposalAccess } from '../dailySuggestionsStore';
import { api, userStore } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  api: {
    getDailyProposal: jest.fn(),
    generateDailyProposal: jest.fn(),
    actOnDailyProposal: jest.fn(),
    updateDailyProposal: jest.fn(),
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

  test('update replaces items on the active daily proposal in place', async () => {
    const original = {
      id: 'prop_edit_1',
      date: '2026-12-18',
      items: [
        { id: 't1', closet_item_id: 't1', role: 'top', name: 'Long-Sleeve Tee' },
        { id: 'h1', closet_item_id: 'h1', role: 'accessory', name: 'Pom Pom Beanie' },
      ],
    };
    const updated = {
      ...original,
      items: [
        { id: 't1', closet_item_id: 't1', role: 'top', name: 'Long-Sleeve Tee' },
        { id: 'h2', closet_item_id: 'h2', role: 'accessory', name: 'Black Cuffed Beanie' },
      ],
      harmony_score: 96,
    };

    userStore.get.mockReturnValue(freeUser);
    dailySuggestionsStore.setProposals([original]);
    api.updateDailyProposal.mockResolvedValueOnce(updated);

    const res = await dailySuggestionsStore.update('prop_edit_1', {
      items: [
        { closet_item_id: 't1', role: 'top' },
        { closet_item_id: 'h2', role: 'accessory' },
      ],
    });

    expect(api.updateDailyProposal).toHaveBeenCalledWith('prop_edit_1', {
      items: [
        { closet_item_id: 't1', role: 'top' },
        { closet_item_id: 'h2', role: 'accessory' },
      ],
    });
    expect(res).toEqual(updated);
    expect(dailySuggestionsStore.getSnapshot().dailyProposal).toEqual(updated);
    expect(dailySuggestionsStore.getSnapshot().proposals[0]).toEqual(updated);
  });
});
