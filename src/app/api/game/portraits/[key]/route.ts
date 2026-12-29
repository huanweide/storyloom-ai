import { portraitResponse } from "@/core/game/resident-portrait";

/** 按公开的造型编号取图，不查个人档案。 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  return portraitResponse((await params).key, true);
}
