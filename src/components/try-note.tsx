"use client";
import { useSearchParams } from "next/navigation";

export function TryNote() {
  const params = useSearchParams();
  const text = params.has("busy") ? "Many demos were started from your address in the last hour. Try again later." : params.has("ended") ? "This demo has ended. Each one lasts a day at most. Start a new one here." : "";
  return text ? <p className="problem" role="status">{text}</p> : null;
}
