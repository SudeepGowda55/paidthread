import { currentWorkspace, handle } from "@/server/http";
import { workspaceState } from "@/server/state";

export const dynamic = "force-dynamic";

export const GET = () => handle(async () => workspaceState(await currentWorkspace()));
