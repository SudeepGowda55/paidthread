import { pageMeta } from "@/lib/site";
import { Console } from "@/components/console/console";

export const metadata = pageMeta(
  "/console",
  "Console",
  "Type a customer's chat order, get a priced draft from the bakery's menu, send a Ziina payment link, and watch the order turn paid from the signed webhook.",
);

export default function ConsolePage() {
  return <Console />;
}
