import { Hero, SceneLayer } from "@/components/home/hero";
import { Story } from "@/components/home/story";
import { After } from "@/components/home/after";
import chaos from "../../../data/chaos-200.json";
import parserEval from "../../../data/parser-eval.json";

export default function Home() {
  const model = Object.entries(parserEval).find(([k]) => k.startsWith("model"))?.[1];
  const proof = {
    orders: chaos.orders,
    matches: chaos.matches_ground_truth,
    wrong: chaos.marked_paid_wrongly,
    clicks: chaos.link_clicks,
    settle: Math.round(chaos.lost_webhook_settle_seconds.p50 ?? 0),
    lost: chaos.injected.lost_all_webhooks,
    modelRight: model?.right ?? 0,
    rulesRight: parserEval.rules.right,
  };
  return (
    <main>
      <SceneLayer />
      <Hero />
      <Story />
      <After proof={proof} />
    </main>
  );
}
