export type FamilyPromptCategory =
  | 'food'
  | 'childhood'
  | 'home'
  | 'wisdom'
  | 'work'
  | 'elders';

export interface FamilyPromptItem {
  id: string;
  category: FamilyPromptCategory;
  question: string;
  helper: string;
  suggestedModes: Array<'text' | 'photo' | 'voice_note'>;
  elderFriendly?: boolean;
}

export const FAMILY_PROMPT_CATEGORY_LABELS: Record<FamilyPromptCategory, string> = {
  food: 'Food & kitchen',
  childhood: 'Childhood & growing up',
  home: 'Home & place',
  wisdom: 'Family wisdom & songs',
  work: 'Work & craft',
  elders: 'Elder voices',
};

export const FAMILY_PROMPTS_LIBRARY: FamilyPromptItem[] = [
  {
    id: 'prompt_family_recipe',
    category: 'food',
    question: 'What is a family recipe you love?',
    helper: 'Share the ingredients, who cooked it best, or a photo of the dish.',
    suggestedModes: ['text', 'photo', 'voice_note'],
    elderFriendly: true,
  },
  {
    id: 'prompt_best_childhood_memory',
    category: 'childhood',
    question: 'What is your best childhood memory?',
    helper: 'A game, a rainy afternoon, a journey, or someone who made you laugh.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_sounds_smells_home',
    category: 'home',
    question: 'What sounds or smells remind you of home?',
    helper: 'Morning markets, rain on zinc roofs, wood smoke, or spices in the pot.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_taught_skill',
    category: 'work',
    question: 'Who taught you an important skill with their hands?',
    helper: 'Cooking, farming, sewing, carpentry, trading, or fixing things at home.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_song_or_proverb',
    category: 'wisdom',
    question: 'What song, proverb, or saying do people in your family still repeat?',
    helper: 'Record it in your own voice or write it down in any language.',
    suggestedModes: ['voice_note', 'text', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_cared_for_you',
    category: 'childhood',
    question: 'Who made sure you felt cared for when you were young?',
    helper: 'A parent, aunt, uncle, grandparent, older sibling, or neighbour.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_festival_celebration',
    category: 'home',
    question: 'What festival, homecoming, or family celebration stays clear in your mind?',
    helper: 'Remember the people, music, clothes, or meals that brought everyone together.',
    suggestedModes: ['photo', 'text', 'voice_note'],
    elderFriendly: true,
  },
  {
    id: 'prompt_first_school_or_work',
    category: 'work',
    question: 'What was your first school, workshop, or job like?',
    helper: 'Who walked with you, and what lesson stayed with you?',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_home_nickname',
    category: 'childhood',
    question: 'What nickname did people call you at home, and how did it start?',
    helper: 'Even two sentences help younger relatives remember where the name came from.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_photo_or_object',
    category: 'home',
    question: 'What old photo or object at home means a lot to your family?',
    helper: 'Take a photo of it and tell the story behind it.',
    suggestedModes: ['photo', 'text', 'voice_note'],
    elderFriendly: true,
  },
  {
    id: 'prompt_meal_same_table',
    category: 'food',
    question: 'What meal brings everyone back to the same table?',
    helper: 'Name the dish and the person who always makes sure there is enough.',
    suggestedModes: ['text', 'photo', 'voice_note'],
    elderFriendly: true,
  },
  {
    id: 'prompt_elder_greeting_roots',
    category: 'elders',
    question: 'What do you want younger relatives to know about where our family comes from?',
    helper: 'Ideal for sitting with an elder and recording their voice or words.',
    suggestedModes: ['voice_note', 'text', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_elder_advice',
    category: 'elders',
    question: 'What advice from an elder still guides you today?',
    helper: 'Share who said it, what it means, and when you remember it most.',
    suggestedModes: ['voice_note', 'text', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_normal_weekend',
    category: 'childhood',
    question: "What was a normal weekend like in your parents' or grandparents' house?",
    helper: 'Morning chores, visitors, evening stories, or resting under a tree.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_hard_season_together',
    category: 'wisdom',
    question: 'How did your family help each other through a difficult time?',
    helper: 'Private by default — share only what feels right to preserve.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
  {
    id: 'prompt_journey_or_move',
    category: 'home',
    question: 'What journey or move changed life for you or your family?',
    helper: 'Moving to another town, city, or country, and what stayed with you.',
    suggestedModes: ['text', 'voice_note', 'photo'],
    elderFriendly: true,
  },
];

export function getPromptById(promptId?: string | null): FamilyPromptItem | null {
  if (!promptId) return null;
  return FAMILY_PROMPTS_LIBRARY.find((p) => p.id === promptId) || null;
}

/**
 * Returns a deterministic UTC week index so everyone sees the same gentle
 * Prompt of the Week for a given calendar week, skipping prompts the user
 * has explicitly dismissed.
 */
export function getUtcWeekNumber(referenceDate: Date = new Date()): number {
  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  // Offset by 3 days so UTC week boundary aligns with Monday 00:00 UTC
  return Math.floor((referenceDate.getTime() + 3 * 24 * 60 * 60 * 1000) / msPerWeek);
}

export function getPromptOfTheWeek(
  skippedPromptIds: Iterable<string>,
  referenceDate: Date = new Date(),
): FamilyPromptItem | null {
  const skipped = new Set(skippedPromptIds);
  const available = FAMILY_PROMPTS_LIBRARY.filter((p) => !skipped.has(p.id));
  if (available.length === 0) return null;
  const weekIdx = getUtcWeekNumber(referenceDate);
  const fullLen = FAMILY_PROMPTS_LIBRARY.length;
  for (let offset = 0; offset < fullLen; offset += 1) {
    const candidate = FAMILY_PROMPTS_LIBRARY[(weekIdx + offset) % fullLen];
    if (!skipped.has(candidate.id)) {
      return candidate;
    }
  }
  return available[0];
}
