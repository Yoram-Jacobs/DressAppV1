import { createSimpleStore } from './createSimpleStore';

export const shufflerUIStore = createSimpleStore({
  selectedStyle: 'all',
  tagInput: '',
  selectedTag: '',
  showSuggestions: false,
  coords: null,
  weather: '',
  weatherData: null,
  includeCalendar: false,
  calendarEvents: [],
  calendarLoading: false,
  aiRationale: '',
  aiRationaleOutfitKey: '',
  outerwearFocusIdx: 0,
  outerwearShellFocusIdx: 0,
  topFocusIdx: 0,
  fullBodyFocusIdx: 0,
  bottomFocusIdx: 0,
  shoeFocusIdx: 0,
  accessoryFocusIdx: 0,
  outerwearSelectedIdx: null,
  outerwearShellSelectedIdx: null,
  topSelectedIdx: null,
  fullBodySelectedIdx: null,
  bottomSelectedIdx: null,
  shoeSelectedIdx: null,
  accessorySelectedIdx: null,
  isFullBodyMode: false,
  includeOuterwear: false,
  includeOuterwearShell: false,
  includeAccessory: false,
  accessorySubFilter: 'all',
  editingProposal: null,
  pendingSlotReplacement: null,
  activeFloaterItemId: null,
  isSpinning: false,
  saving: false
}, {
  storageKey: 'dressapp_shuffler_store',
  persistKeys: [
    'selectedStyle',
    'tagInput',
    'selectedTag',
    'coords',
    'weather',
    'includeCalendar',
    'calendarEvents',
    'outerwearFocusIdx',
    'outerwearShellFocusIdx',
    'topFocusIdx',
    'fullBodyFocusIdx',
    'bottomFocusIdx',
    'shoeFocusIdx',
    'accessoryFocusIdx',
    'outerwearSelectedIdx',
    'outerwearShellSelectedIdx',
    'topSelectedIdx',
    'fullBodySelectedIdx',
    'bottomSelectedIdx',
    'shoeSelectedIdx',
    'accessorySelectedIdx',
    'isFullBodyMode',
    'includeOuterwear',
    'includeOuterwearShell',
    'includeAccessory',
    'accessorySubFilter'
  ]
});

export function requestShufflerSlotReplacement(role, item) {
  if (!item) return;
  shufflerUIStore.set({
    pendingSlotReplacement: {
      role,
      item,
      token: Date.now() + Math.random()
    }
  });
}

export function clearShufflerSlotReplacement() {
  shufflerUIStore.set({ pendingSlotReplacement: null });
}
