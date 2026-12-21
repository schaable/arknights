// Optional presentation overrides. Loading and availability are generated from sources.
export const storyOverrides = {
  'activities/act9d0/level_act9d0_05_beg': { choiceSpeaker: 'Scout' },
  'obt/guide/beg/0_welcome_to_guide': { slug: 'prologue-1', cover: ['image', 'bg_0_babel'] },
  'obt/guide/beg/2_guide_to_home': { slug: 'prologue-2', cover: ['background', 'bg_indoor_1'] },
  'obt/main/level_main_01-01_beg': { slug: '1-1-before', cover: ['image', 'avg_9_2'] },
  'activities/act10d5/level_act10d5_st01': { slug: 'habits', cover: ['background', 'bg_canteen'] },
};

// The choice text reveals Scout's identity; keep the visible label anonymous.
// Review notes identify the actual speaker without changing the source script.
export const choiceSpeaker = (key) => storyOverrides[key]?.choiceSpeaker || 'Doctor';
