import { NextResponse } from "next/server";

export async function GET() {
  if (!process.env.MAIA_URL || !process.env.MAIA_TOKEN) {
    return NextResponse.json({ error: "Missing MAIA_URL or MAIA_TOKEN" }, { status: 500 });
  }
  const res = await fetch(process.env.MAIA_URL, {
    headers: { Authorization: `Bearer ${process.env.MAIA_TOKEN}` },
  });
  const data = await res.json();
  return NextResponse.json(data);
}