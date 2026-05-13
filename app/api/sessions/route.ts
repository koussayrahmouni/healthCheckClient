// app/api/sessions/route.ts second project
import { NextResponse } from "next/server";

export async function GET() {
  if (!process.env.SESSIONS_API_URL || !process.env.SESSIONS_API_KEY) {
    console.error("Missing SESSIONS_API_URL or SESSIONS_API_KEY in .env.local");
    return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
  }

  const res = await fetch(process.env.SESSIONS_API_URL, {
    headers: {
      "Authorization": `Bearer ${process.env.SESSIONS_API_KEY}`,
    },
  });

  if (!res.ok) {
    return NextResponse.json(
      { error: `Upstream error: ${res.status}` },
      { status: res.status }
    );
  }

  const data = await res.json();
  return NextResponse.json(data);
}