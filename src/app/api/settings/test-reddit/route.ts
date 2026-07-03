import { NextResponse } from "next/server";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { RedditApiError } from "@/lib/reddit/errors";

export async function POST() {
  try {
    const client = await redditClientFromSettings();
    const me = await client.me();
    return NextResponse.json({
      ok: true,
      username: me.name,
      linkKarma: me.link_karma,
      commentKarma: me.comment_karma,
    });
  } catch (err) {
    const message =
      err instanceof RedditApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : "Unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
