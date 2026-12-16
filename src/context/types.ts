export type ContextLayer = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";

export type LayerBudgets = Record<ContextLayer, number>;

export interface ContextPack {
  L0_goal: string;
  L1_plan: string;
  L2_repoMap: string;
  L3_files: string;
  L4_recent: string;
  L5_history: string;
  totalEstimatedTokens: number;
  dropped: string[];
}
