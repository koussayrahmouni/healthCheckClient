// app/api/zabbix/route.ts second project 
import { callZabbix } from "@/lib/zabbix";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const { method, params = {} } = await request.json();

    if (!method || typeof method !== "string") {
      return NextResponse.json(
        { error: "Method is required" },
        { status: 400 }
      );
    }

    const result = await callZabbix(method, params);

    return NextResponse.json({ result });
  } catch (error: any) {
    console.error("❌ Zabbix proxy error:", error.message);

    return NextResponse.json(
      { error: error.message || "Internal error" },
      { status: 400 }
    );
  }
}