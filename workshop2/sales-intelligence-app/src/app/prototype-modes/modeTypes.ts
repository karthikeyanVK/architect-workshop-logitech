// PROTOTYPE — shared type contract for all three mode files

export type SuggestedQuestion = {
  id: string;
  text: string;
};

export type ModeConfig = {
  id: string;
  name: string;
  tagline: string;        // 1 line shown in mode-selector pill
  description: string;   // 2-3 sentences shown in main area empty state
  icon: string;          // emoji
  badge: string;         // e.g. "Analytics" / "Playbooks" / "Decisions"
  badgeColor: string;    // tailwind classes, e.g. "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
  questions: SuggestedQuestion[];
  MockResponse: React.FC<{ questionId: string }>;
};
