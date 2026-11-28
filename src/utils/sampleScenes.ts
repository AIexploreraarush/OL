import { SampleScene } from "../types/omnilens";

function drawWorkspaceDeskScene(canvas: HTMLCanvasElement) {
  canvas.width = 960;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 0, 720);
  bg.addColorStop(0, "#1e293b");
  bg.addColorStop(1, "#0f172a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, 720);

  // Clean document / slide card preview
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(110, 95, 740, 530);

  ctx.fillStyle = "#0284c7";
  ctx.fillRect(110, 95, 740, 78);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 30px sans-serif";
  ctx.fillText("Q4 Product Roadmap — Key Milestones", 146, 145);

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 26px sans-serif";
  ctx.fillText("1. Live Voice & Screen Multimodal Engine", 146, 240);
  ctx.font = "22px sans-serif";
  ctx.fillStyle = "#334155";
  ctx.fillText("Target launch: December 12 · Owner: Core Platform", 174, 280);

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 26px sans-serif";
  ctx.fillText("2. Browser Tab & Grounded Web Actions", 146, 355);
  ctx.font = "22px sans-serif";
  ctx.fillStyle = "#334155";
  ctx.fillText("Real-time search, URL summaries, and note capture", 174, 395);

  ctx.fillStyle = "#fef3c7";
  ctx.fillRect(146, 465, 668, 110);
  ctx.fillStyle = "#92400e";
  ctx.font = "bold 24px monospace";
  ctx.fillText("ACTION ITEM: Finalize API docs & latency tests", 170, 530);
}

export const SAMPLE_SCENES: SampleScene[] = [
  {
    id: "workspace-slide",
    title: "Roadmap Slide",
    subtitle: "Document & action items preview",
    renderCanvas: drawWorkspaceDeskScene,
  },
  {
    id: "city-street",
    title: "City Street",
    subtitle: "Outdoor urban camera view",
    imageUrl: "/src/assets/images/scene_sidewalk_hazard_1795860605814.jpg",
  },
  {
    id: "park-scene",
    title: "Park Walkway",
    subtitle: "Outdoor afternoon scene",
    imageUrl: "/src/assets/images/scene_park_pathway_1795860606903.jpg",
  },
];
