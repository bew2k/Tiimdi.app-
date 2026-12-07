/** Shapes of the Tiimdi REST API (see app/main.py and app/db.py in the repository root). */
export type Category = 'canteen' | 'fastfood' | 'cafe' | 'bakery' | 'grocery' | 'coffee';
export type DealType = 'regular' | 'surprise_box' | 'happy_hour';
export type SortKey = 'best' | 'ml' | 'price' | 'distance' | 'discount';
export type ScorePart = 'discount' | 'cheap' | 'close' | 'popular';

export interface MenuItem {
  id?: number;
  name: string;
  price: number;
  category: string;
}

export interface Deal {
  id: number;
  title: string;
  price: number;
  old_price: number | null;
  description: string | null;
  upvotes: number;
  ends_at: string | null;
  deal_type: DealType;
  status: string;
  venue_id: number;
  venue_name: string;
  category: string;
  address: string | null;
  rating: number | null;
  lat: number;
  lon: number;
  venue_photo: string | null;
  venue_menu_photo: string | null;
  venue_hours: string | null;
  venue_phone: string | null;
  venue_verified: boolean;
  distance_m?: number;
  discount_pct?: number;
  score?: number;
  score_parts?: Record<ScorePart, number>;
  ml_score?: number;
  ml_why?: [string, number][];
  saved_at?: string;
}

export interface Venue {
  id: number;
  name: string;
  category: string;
  address: string | null;
  rating: number | null;
  photo_url: string | null;
  menu_photo_url: string | null;
  hours: string | null;
  phone: string | null;
  verified: boolean;
  lat: number;
  lon: number;
  distance_m: number;
  active_deals: number;
  menu_items: MenuItem[];
}

export interface DealsResponse {
  count: number;
  cached: boolean;
  ranker?: 'formula' | 'ml';
  items: Deal[];
}

export interface RecommendResponse {
  advice: string;
  advice_source: 'ai' | 'rules';
  items: Deal[];
}

export interface Review {
  id: number;
  author: string;
  rating: number;
  body: string;
  created_at: string;
}

export interface ReviewsResponse {
  count: number;
  avg: number | null;
  rating: number | null;
  items: Review[];
}

export type Role = 'user' | 'business' | 'mod' | 'admin';

export interface User {
  id: number;
  username: string;
  email: string | null;
  display_name: string | null;
  role: Role;
  points: number;
  created_at: string;
  stats?: {
    saved_count: number;
    upvotes_count: number;
    deals_count: number;
    my_deals: { id: number; title: string; price: number; status: string; venue_name: string }[];
  };
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Dish {
  item_id: number;
  dish_name: string;
  price: number;
  venue_id: number;
  venue_name: string;
  lat: number;
  lon: number;
  distance_m: number;
}

export interface ComboPart {
  kind: 'deal' | 'dish';
  id?: number | null;
  venue_id: number;
  venue_name: string;
  name: string;
  price: number;
  same_venue?: boolean;
}

export interface Combo {
  budget: number;
  total_price: number;
  main: ComboPart;
  addon: ComboPart | null;
}

export interface AskResponse {
  reply: string;
  deals?: Deal[];
  dishes?: Dish[];
  combo?: Combo | null;
  show_support_form?: boolean;
}

export type SupportTopic = 'general' | 'wrong_price' | 'business' | 'bug';
