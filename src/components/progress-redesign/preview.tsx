"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  Layers3,
  ClipboardList,
  ArrowUpRight,
  FlaskConical,
  MapPinned,
  Sparkles,
  HardHat,
  Files,
  Compass,
} from "lucide-react";
import { toast } from "sonner";
import {
  screens,
  exampleRooms,
  initialSite,
  template,
  type Navigate,
  type Screen,
} from "./data";
import { FocusModeToggle } from "./ui";
import { Sites, Overview } from "./sites";
import Structure from "./structure";
import Plans, { type Layout } from "./plans";
import Checklist from "./checklist";
import Templates from "./templates";
import "./workspace.css";

const icons = {
  sites: Building2,
  overview: Compass,
  structure: Layers3,
  plans: MapPinned,
  checklist: ClipboardList,
  templates: Files,
};
export default function Preview() {
  const search = useSearchParams();
  const key = search.get("screen") ?? "overview";
  const screen = Object.hasOwn(screens, key) ? (key as Screen) : "overview";
  const [focus, setFocus] = useState(false);
  const [sites, setSites] = useState([initialSite]);
  const [work, setWork] = useState(exampleRooms);
  const [saved, save] = useState<Record<string, Layout>>({});
  const [uploads, setUploads] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState<Record<string, number>>({ "Wing 2": 8 });
  const [activities, setActivities] = useState(template);
  const [name, setName] = useState("Orchid Civil BOQ");
  const [history, setHistory] = useState<Record<string, string[]>>({
    "Flat 31 / Hall": [
      "Flooring · 2 steps checked",
      "Paint · Waiting for plaster curing",
    ],
  });
  const go: Navigate = (s, params = {}) => {
    window.history.pushState(
      null,
      "",
      `?${new URLSearchParams({ screen: s, ...params })}`,
    );
    document.querySelector(".prw main")?.scrollTo(0, 0);
  };
  const site = sites[Number(search.get("site"))] ?? sites[0];
  return (
    <div className={`prw workspace ${focus ? "focused" : ""}`}>
      <aside>
        <div className="brand">
          <div>
            <HardHat />
          </div>
          <div>
            SAEC ERP<small>Engineering workspace</small>
          </div>
        </div>
        <small>WORKSPACE</small>
        {(["sites", "templates"] as const).map((s, i) => {
          const Icon = icons[s];
          return (
            <button key={s} aria-pressed={screen === s} onClick={() => go(s)}>
              <Icon />
              {i ? "Checklist Templates" : "Site Management"}
            </button>
          );
        })}
        <small>PROJECT</small>
        <button onClick={() => go("overview")}>
          <Building2 />
          {sites[0].name}
          <ArrowUpRight className="ml-auto" />
        </button>
        <div className="rail">
          {(["overview", "structure", "plans", "checklist"] as const).map(
            (s) => {
              const Icon = icons[s];
              return (
                <button
                  key={s}
                  aria-pressed={screen === s}
                  onClick={() => go(s)}
                >
                  <Icon />
                  {screens[s]}
                </button>
              );
            },
          )}
        </div>
        <div className="profile">
          <span>SE</span>
          <div>
            Site Engineer<small>Preview account</small>
          </div>
        </div>
      </aside>
      <main>
        <div className="jump">
          <FocusModeToggle focus={focus} toggle={() => setFocus(!focus)} />
          <span>
            <FlaskConical /> Local preview
          </span>
          <nav aria-label="Prototype screens">
            {(Object.keys(screens) as Screen[]).map((s, i) => (
              <button
                key={s}
                onClick={() => go(s)}
                aria-current={screen === s ? "page" : undefined}
              >
                <small>0{i + 1}</small>
                {screens[s]}
              </button>
            ))}
          </nav>
        </div>
        <div className="desk" key={screen}>
          {screen === "sites" && <Sites {...{ sites, setSites, go }} />}
          {screen === "overview" && (
            <Overview
              key={site.code}
              {...{ site, go, counts }}
              sample={site === sites[0]}
              update={(next) =>
                setSites(sites.map((s) => (s === site ? next : s)))
              }
            />
          )}
          {screen === "structure" && (
            <Structure {...{ go, counts }} save={setCounts} />
          )}
          {screen === "plans" && (
            <Plans {...{ go, saved, save, uploads, setUploads, work }} />
          )}
          {screen === "checklist" && (
            <Checklist
              {...{ work, setWork, history, setHistory, go, activities }}
            />
          )}
          {screen === "templates" && (
            <Templates {...{ activities, setActivities, name, setName }} />
          )}
        </div>
        <div className="dock">
          <small>Sample data · Changes reset on refresh</small>
          <button
            onClick={() => toast("AI is disconnected in this local preview.")}
          >
            <Sparkles /> Ask AI
          </button>
        </div>
      </main>
    </div>
  );
}
