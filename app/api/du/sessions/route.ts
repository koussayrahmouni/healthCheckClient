import { NextResponse } from "next/server";

export async function GET() {
  if (!process.env.DU_URL || !process.env.DU_TOKEN) {
    return NextResponse.json({ error: "Missing DU_URL or DU_TOKEN" }, { status: 500 });
  }
  const res = await fetch(`${process.env.DU_URL}/sessions`, {
    headers: { Authorization: `Bearer ${process.env.DU_TOKEN}` },
  });
  const data = await res.json();
  return NextResponse.json(data);
}