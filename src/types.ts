import type {
  FeedbackCategory,
  GameSettings,
  MatchKind,
  NotificationKind,
  SpecialEventComplexity,
  SpecialEventStatus,
} from './shared/rules';

export interface UserProfile {
  id: string;
  full_name?: string;
  username: string;
  email?: string;
  phone_number?: string;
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
  friendship_id: string;
  id: string;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  last_seen: string;
  online: boolean;
}

export interface FriendRequestItem {
  friendship_id: string;
  user_id: string;
  username: string;
  points: number;
  rank_title: string;
  created_at: string;
}

export interface MatchInviteItem {
  invite_id: string;
  match_id: string;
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
  id: string;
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
  id: string;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  status: 'WAITING' | 'ACTIVE' | 'DELIBERATING' | 'FINISHED' | 'CANCELLED';
  current_phase: number;
  team: 'A' | 'B';
  match_kind?: MatchKind;
  event_id?: string;
  event_round?: number;
}

export interface RecentMatchSummary {
  id: string;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  winner_team: string | null;
  created_at: string;
  team: 'A' | 'B';
  points_delta: number;
  match_kind?: MatchKind;
  event_id?: string;
  event_round?: number;
}

export interface SocialSyncResponse {
  user: UserProfile;
  whatsapp_phone: string;
  whatsapp_group_url: string;
  friends: FriendItem[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  incomingInvites: MatchInviteItem[];
  openMatches: OpenMatchItem[];
  myActiveMatches: ActiveMatchSummary[];
  myRecentMatches: RecentMatchSummary[];
  leaderboard: Array<{
    id: string;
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
  id: string;
  user_id: string;
  team: 'A' | 'B';
  role_label: string;
  skills_used: number;
  points_delta: number;
  points_applied?: boolean;
  username: string;
  points: number;
  rank_title: string;
  is_premium: number;
  online: boolean;
}

export interface MatchMessage {
  id: string;
  match_id: string;
  user_id: string;
  sender_name: string;
  team: 'A' | 'B' | 'JUDGE';
  phase: number;
  content: string;
  was_cut_off: number;
  created_at: string;
}

export interface MatchRoomState {
  id: string;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  status: 'WAITING' | 'ACTIVE' | 'DELIBERATING' | 'FINISHED' | 'CANCELLED';
  current_phase: number;
  current_turn_team: 'A' | 'B' | 'ALL';
  turn_step: number;
  phase_ends_at: number | null;
  awaiting_turn_narration: boolean;
  narration_message_id: string;
  narration_speaker_name: string;
  narration_team: 'A' | 'B' | 'JUDGE' | '';
  narration_text: string;
  narration_duration_sec: number;
  winner_team: 'A' | 'B' | 'DRAW' | null;
  judge_question: string | null;
  is_public: boolean;
  host_user_id: string;
  match_kind?: MatchKind;
  event_id?: string;
  event_round?: number;
  created_at: string;
}

export interface MatchSyncResponse {
  match: MatchRoomState;
  caseData: CaseData | null;
  verdictData: VerdictData | null;
  participants: MatchParticipant[];
  messages: MatchMessage[];
  settings: GameSettings;
  serverNow: number;
}

export interface AppNotification {
  id: string;
  recipient_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string;
  read: boolean;
  actor_username: string;
  created_at: string;
}

export interface MatchmakingTicket {
  uid: string;
  username: string;
  rank_title: string;
  points: number;
  is_premium: number;
  mode: '1v1' | '2v2';
  legal_branch: string;
  status: 'WAITING' | 'MATCHED' | 'CANCELLED';
  match_id: string;
  match_code: string;
  created_at: string;
  updated_at: string;
}

export interface SpecialEvent {
  id: string;
  title: string;
  description: string;
  legal_branch: string;
  complexity: SpecialEventComplexity;
  prize_description: string;
  case_data: CaseData;
  is_active: boolean;
  status: SpecialEventStatus;
  cancel_reason?: string;
  current_round: number;
  champion_uid: string;
  champion_username: string;
  ai_strategy_note: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface EventRegistration {
  uid: string;
  username: string;
  rank_title: string;
  points: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ELIMINATED' | 'CHAMPION';
  note: string;
  requested_at: string;
  updated_at: string;
}

export interface EventBracketMatch {
  id: string;
  event_id: string;
  round: number;
  slot: number;
  round_label: string;
  match_id: string;
  match_code: string;
  player_a_uid: string;
  player_a_username: string;
  player_b_uid: string;
  player_b_username: string;
  winner_uid: string;
  winner_username: string;
  status: 'READY' | 'BYE' | 'FINISHED';
  strategy_reason: string;
  updated_at: string;
}

export interface AdminAnalyticsIdea {
  titulo: string;
  rama: string;
  complejidad: SpecialEventComplexity;
  premio_sugerido: string;
  motivo: string;
}

export interface AdminAnalyticsInsight {
  interpretacion_estadistica: string;
  guion_narrador: string;
  recomendaciones_diarias: string[];
  ideas_eventos_especiales: AdminAnalyticsIdea[];
}

export interface FeedbackItem {
  id: string;
  uid: string;
  username: string;
  full_name: string;
  category: FeedbackCategory;
  subject: string;
  message: string;
  status: 'PENDING' | 'REVIEWED';
  admin_note: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  body: string;
  sent_by: string;
  recipient_count: number;
  created_at: string;
}



