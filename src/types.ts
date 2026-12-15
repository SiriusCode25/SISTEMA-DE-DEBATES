import type { GameSettings } from './shared/rules';

export interface UserProfile {
  id: number;
  username: string;
  role: 'USER' | 'ADMIN';
  points: number;
  rank_title: string;
  is_premium: number;
  is_banned: number;
  tutorial_completed: number;
  last_seen: string;
  created_at: string;
}

export interface FriendItem {
  friendship_id: number;
  id: number;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  last_seen: string;
  online: boolean;
}

export interface FriendRequestItem {
  friendship_id: number;
  user_id: number;
  username: string;
  points: number;
  rank_title: string;
  created_at: string;
}

export interface MatchInviteItem {
  invite_id: number;
  match_id: number;
  team: 'A' | 'B';
  created_at: string;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  sender_username: string;
  sender_rank: string;
}

export interface OpenMatchItem {
  id: number;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  status: string;
  created_at: string;
  host_username: string | null;
  host_rank: string | null;
  host_points: number | null;
  participant_count: number;
}

export interface ActiveMatchSummary {
  id: number;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  status: 'WAITING' | 'ACTIVE' | 'DELIBERATING' | 'FINISHED';
  current_phase: number;
  team: 'A' | 'B';
}

export interface RecentMatchSummary {
  id: number;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  winner_team: string | null;
  created_at: string;
  team: 'A' | 'B';
  points_delta: number;
}

export interface SocialSyncResponse {
  user: UserProfile;
  whatsapp_phone: string;
  friends: FriendItem[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  incomingInvites: MatchInviteItem[];
  openMatches: OpenMatchItem[];
  myActiveMatches: ActiveMatchSummary[];
  myRecentMatches: RecentMatchSummary[];
  leaderboard: Array<{
    id: number;
    username: string;
    points: number;
    rank_title: string;
    is_premium: number;
  }>;
}

export interface CaseData {
  titulo: string;
  narracion_voz: string;
  contexto_hechos: string;
  postura_a_favor: string;
  postura_en_contra: string;
  leyes_en_conflicto: string[];
}

export interface VerdictData {
  winner_team: 'A' | 'B' | 'DRAW';
  score_a: number;
  score_b: number;
  resumen_fallo: string;
  fortalezas_a: string;
  fortalezas_b: string;
  fundamento_juridico: string;
  mejor_argumento: string;
}

export interface MatchParticipant {
  id: number;
  user_id: number;
  team: 'A' | 'B';
  role_label: string;
  skills_used: number;
  points_delta: number;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  online: boolean;
}

export interface MatchMessage {
  id: number;
  match_id: number;
  user_id: number | null;
  sender_name: string;
  team: 'A' | 'B' | 'JUDGE';
  phase: number;
  content: string;
  was_cut_off: number;
  created_at: string;
}

export interface MatchSyncResponse {
  match: {
    id: number;
    code: string;
    mode: '1v1' | '2v2';
    legal_branch: string;
    case_title: string;
    status: 'WAITING' | 'ACTIVE' | 'DELIBERATING' | 'FINISHED';
    current_phase: number;
    current_turn_team: 'A' | 'B' | 'ALL';
    turn_step: number;
    phase_ends_at: number | null;
    winner_team: 'A' | 'B' | 'DRAW' | null;
    judge_question: string | null;
    is_public: number;
    host_user_id: number | null;
    created_at: string;
  };
  caseData: CaseData | null;
  verdictData: VerdictData | null;
  participants: MatchParticipant[];
  messages: MatchMessage[];
  settings: GameSettings;
  serverNow: number;
}
