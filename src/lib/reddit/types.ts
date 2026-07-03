/** Reddit API listing envelope */
export type Listing<T> = {
  kind: "Listing";
  data: {
    after: string | null;
    before: string | null;
    children: { kind: string; data: T }[];
  };
};

/** t3 — link/submission */
export type RedditPost = {
  id: string;
  name: string; // fullname t3_xxx
  subreddit: string;
  title: string;
  selftext: string;
  author: string;
  permalink: string;
  url: string;
  created_utc: number;
  score: number;
  num_comments: number;
  locked: boolean;
  archived: boolean;
  over_18: boolean;
  removed_by_category: string | null;
  is_self: boolean;
};

/** t1 — comment */
export type RedditComment = {
  id: string;
  name: string; // fullname t1_xxx
  subreddit: string;
  body: string;
  author: string;
  permalink: string;
  link_id: string; // t3_xxx of parent post
  parent_id: string; // t1_xxx or t3_xxx
  created_utc: number;
  score: number;
  locked: boolean;
  archived?: boolean;
  banned_by?: string | null;
  replies?: Listing<RedditComment> | "";
};

export type SubredditAbout = {
  id: string;
  name: string; // fullname t5_xxx
  display_name: string;
  title: string;
  public_description: string;
  description: string;
  subscribers: number;
  active_user_count: number | null;
  over18: boolean;
  subreddit_type: string; // public | restricted | private
  user_is_banned?: boolean | null;
};

export type SubredditRule = {
  kind: string;
  short_name: string;
  description: string;
  violation_reason: string;
  priority: number;
};

export type SubredditRulesResponse = {
  rules: SubredditRule[];
  site_rules?: unknown;
};

export type MeResponse = {
  name: string;
  link_karma: number;
  comment_karma: number;
  created_utc: number;
};

/** Response shape of /api/comment and /api/submit (jquery-style) */
export type SubmitApiResponse = {
  json: {
    errors: string[][];
    data?: {
      things?: { kind: string; data: RedditComment | RedditPost }[];
      // /api/submit returns these instead of things
      id?: string;
      name?: string;
      url?: string;
    };
  };
};
