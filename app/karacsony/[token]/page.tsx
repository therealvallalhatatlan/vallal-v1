"use client";

import { useParams } from "next/navigation";
import KaracsonyAudioPlayer from "@/components/KaracsonyAudioPlayer";

export default function KaracsonyTokenPage() {
  const { token } = useParams<{ token: string }>();
  return <KaracsonyAudioPlayer token={token} />;
}
