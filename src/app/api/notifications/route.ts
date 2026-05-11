import { NextResponse } from 'next/server';

// Notifications are intentionally disabled in the MVP.
export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({ due: [], upcoming: [], status: 'disabled' });
}
