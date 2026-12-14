"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { SoundBank } from "@/engine/audio/audio-engine";
import type { BodyFinish, FingerboardWood, GuitarStyle, PickguardColor } from "@/engine/fretboard/body-styles";
import { createDemoSong } from "@/engine/music/demo-songs";
import type { Song } from "@/engine/music/schema";
import type { TransportStatus } from "@/engine/playback/transport";
import {
  applyFingering,
  setEventPositions,
  type FingeredNote,
  type FingeringMode,
} from "@/engine/fingering";
import type { Track } from "@/engine/music/schema";
import {
  DEFAULT_FINGERING_UI,
  toEnginePreferences,
  type FingeringUiPrefs,
} from "@/features/fingering/preferences";
import { parseInWorker } from "@/features/import/import-client";
import { importKindFor } from "@/features/import/parse-file";
import { parseAsciiTab } from "@/parsers/ascii-tab/ascii-tab";
import {
  defaultPracticeSettings,
  newProjectId,
  parseProjectFile,
  serializeProject,
  type PracticeSettings,
  type Project,
} from "@/storage/project";
import { projectRepository } from "@/storage/project-repository";
import { getController } from "./player";
import { sessionTracker, type PracticeMeta } from "@/features/practice/session-tracker";

export type ViewMode = "neck3d" | "flat2d" | "player" | "instructor" | "highway";
export type LabelMode = "fret" | "note" | "finger";

export interface ViewSettings {
  viewMode: ViewMode;
  leftHanded: boolean;
  labelMode: LabelMode;
  showUpcoming: boolean;
  upcomingSeconds: number;
  stringVibration: boolean;
  /** Frets drawn on the 3D neck. */
  visibleFrets: number;
  /** Guitar body style, finish, pickguard, fingerboard and neck frets (see engine/fretboard/body-styles). */
  guitar: GuitarStyle;
  finish: BodyFinish;
  pickguard: PickguardColor;
  fingerboard: FingerboardWood;
  neckFrets: 22 | 24;
  soundBank: SoundBank;
}

export const DEFAULT_VIEW: ViewSettings = {
  viewMode: "neck3d",
  leftHanded: false,
  labelMode: "fret",
  showUpcoming: true,
  upcomingSeconds: 1.5,
  stringVibration: true,
  visibleFrets: 22,
  guitar: "s-style",
  finish: "sunburst",
  pickguard: "white",
  fingerboard: "rosewood",
  neckFrets: 22,
  soundBank: "steel",
};

export interface Notice {
  kind: "info" | "warning" | "error";
  message: string;
}

interface State {
  projectId: string | null;
  projectName: string;
  createdAt: number;
  song: Song;
  settings: PracticeSettings;
  dirty: boolean;
  status: TransportStatus;
  notices: Notice[];
  busy: boolean;
  view: ViewSettings;
  /** Loop selection anchor for shift-click range selection. */
  selectionAnchor: number | null;
  /** Single-level undo for edits that rewrite tab positions. */
  undo: { song: Song; label: string } | null;
  /** Per-user fingering preferences (remembered in this browser). */
  fingeringPrefs: FingeringUiPrefs;
  /** While practicing a generated exercise: the project to return to. */
  exerciseReturn: Pick<State, "projectId" | "projectName" | "createdAt" | "song" | "settings" | "dirty" | "undo"> | null;
}

interface Actions {
  init(): () => void;
  // transport
  togglePlay(): Promise<void>;
  stop(): void;
  seekMeasure(i: number): void;
  stepMeasure(delta: number): void;
  setSpeed(speed: number): void;
  setMetronome(on: boolean): void;
  setCountIn(on: boolean): void;
  setMasterVolume(v: number): void;
  // loop
  selectMeasure(i: number, extend: boolean): void;
  setLoopRange(startMeasure: number, endMeasure: number): void;
  setLoopEnabled(on: boolean): void;
  clearLoop(): void;
  // tracks
  selectTrack(id: string): void;
  toggleMute(id: string): void;
  toggleSolo(id: string): void;
  retuneTrack(id: string, tuning: number[]): void;
  setCapo(id: string, capo: number): string | null;
  // fingering
  addFingerNumbers(trackId: string): void;
  replaceTrack(track: Track, label: string): void;
  setEventPositions(trackId: string, noteIds: string[], notes: readonly FingeredNote[]): void;
  undoLast(): void;
  setFingeringPrefs(patch: Partial<FingeringUiPrefs>): void;
  // exercises
  loadExercise(song: Song, practice?: PracticeMeta): void;
  returnFromExercise(): void;
  // files & projects
  importFile(file: File): Promise<void>;
  importAsciiTab(text: string, name?: string): boolean;
  loadDemo(): void;
  saveProject(name?: string): Promise<void>;
  openProject(id: string): Promise<void>;
  exportProjectJson(): { fileName: string; text: string };
  setProjectName(name: string): void;
  dismissNotice(i: number): void;
  setView(patch: Partial<ViewSettings>): void;
}

export type ProjectStore = State & Actions;

function applySettingsToController(settings: PracticeSettings) {
  const c = getController();
  c.setSpeed(settings.speed);
  c.setMetronome(settings.metronome);
  c.setCountIn(settings.countIn);
  c.setMasterVolume(settings.masterVolume);
  c.setMix({ mutedTrackIds: settings.mutedTrackIds, soloTrackIds: settings.soloTrackIds });
  c.setLoopMeasures(settings.loop, settings.loopEnabled);
}

export const useProjectStore = create<ProjectStore>()(
  persist(
    (set, get) => {
      const patchSettings = (patch: Partial<PracticeSettings>) => {
        set((s) => ({ settings: { ...s.settings, ...patch }, dirty: true }));
      };
      const notify = (n: Notice) => set((s) => ({ notices: [...s.notices.slice(-3), n] }));

      const loadSong = (song: Song, settings: PracticeSettings, meta: Partial<State>) => {
        // Any song change ends a running practice session (loadExercise starts a new one).
        void sessionTracker.finish();
        const c = getController();
        c.load(song);
        applySettingsToController(settings);
        set({ song, settings, status: c.status, selectionAnchor: null, undo: null, exerciseReturn: null, ...meta });
      };
      /** Edit the current song in place, keeping playback position and an undo step. */
      const editSong = (next: Song, label: string) => {
        const c = getController();
        const prev = get().song;
        const t = c.position().time;
        const wasPlaying = c.status === "playing";
        c.load(next);
        applySettingsToController(get().settings);
        c.seek(t);
        if (wasPlaying) void c.play();
        set({ song: next, dirty: true, undo: { song: prev, label } });
      };
      const withTrack = (song: Song, track: Track): Song => ({
        ...song,
        tracks: song.tracks.map((t) => (t.id === track.id ? track : t)),
      });

      const demo = createDemoSong();
      return {
        projectId: null,
        projectName: demo.title,
        createdAt: Date.now(),
        song: demo,
        settings: defaultPracticeSettings(demo),
        dirty: false,
        status: "stopped",
        notices: [],
        busy: false,
        view: DEFAULT_VIEW,
        selectionAnchor: null,
        undo: null,
        fingeringPrefs: DEFAULT_FINGERING_UI,
        exerciseReturn: null,

        init() {
          const c = getController();
          // The controller is created with the demo song; sync it with whatever is in the store.
          if (c.currentTimeline.song !== get().song) c.load(get().song);
          applySettingsToController(get().settings);
          void c.engine.setSoundBank?.(get().view.soundBank);
          return c.onStatusChange((status) => set({ status }));
        },

        async togglePlay() {
          await getController().togglePlay();
        },
        stop() {
          getController().stop();
        },
        seekMeasure(i) {
          getController().seekMeasure(i);
        },
        stepMeasure(delta) {
          getController().stepMeasure(delta);
        },
        setSpeed(speed) {
          getController().setSpeed(speed);
          patchSettings({ speed: getController().speed });
        },
        setMetronome(on) {
          getController().setMetronome(on);
          patchSettings({ metronome: on });
        },
        setCountIn(on) {
          getController().setCountIn(on);
          patchSettings({ countIn: on });
        },
        setMasterVolume(v) {
          getController().setMasterVolume(v);
          patchSettings({ masterVolume: v });
        },

        selectMeasure(i, extend) {
          const anchor = get().selectionAnchor;
          if (extend && anchor !== null) {
            get().setLoopRange(Math.min(anchor, i), Math.max(anchor, i));
          } else {
            set({ selectionAnchor: i });
            getController().seekMeasure(i);
          }
        },
        setLoopRange(startMeasure, endMeasure) {
          const loop = { startMeasure, endMeasure };
          getController().setLoopMeasures(loop, true);
          patchSettings({ loop, loopEnabled: true });
        },
        setLoopEnabled(on) {
          const { loop } = get().settings;
          if (on && !loop) {
            // No range yet: loop the measure under the playhead.
            const t = getController().position().time;
            const m = getController().currentTimeline.measures.find((x) => t >= x.start && t < x.end) ??
              getController().currentTimeline.measures[0]!;
            get().setLoopRange(m.written, m.written);
            return;
          }
          getController().setLoopMeasures(loop, on);
          patchSettings({ loopEnabled: on && !!loop });
        },
        clearLoop() {
          getController().setLoopMeasures(null, false);
          patchSettings({ loop: null, loopEnabled: false });
          set({ selectionAnchor: null });
        },

        selectTrack(id) {
          patchSettings({ selectedTrackId: id });
        },
        toggleMute(id) {
          const s = get().settings;
          const mutedTrackIds = s.mutedTrackIds.includes(id)
            ? s.mutedTrackIds.filter((x) => x !== id)
            : [...s.mutedTrackIds, id];
          getController().setMix({ mutedTrackIds, soloTrackIds: s.soloTrackIds });
          patchSettings({ mutedTrackIds });
        },
        toggleSolo(id) {
          const s = get().settings;
          const soloTrackIds = s.soloTrackIds.includes(id)
            ? s.soloTrackIds.filter((x) => x !== id)
            : [...s.soloTrackIds, id];
          getController().setMix({ mutedTrackIds: s.mutedTrackIds, soloTrackIds });
          patchSettings({ soloTrackIds });
        },
        retuneTrack(id, tuning) {
          const song = get().song;
          const next: Song = {
            ...song,
            tracks: song.tracks.map((t) => {
              if (t.id !== id) return t;
              if (tuning.length !== t.tuning.length) throw new Error("Tuning must keep the same number of strings");
              return {
                ...t,
                tuning: [...tuning],
                notes: t.notes.map((n) => ({ ...n, midiNote: tuning[n.string]! + n.fret })),
              };
            }),
          };
          loadSong(next, get().settings, { dirty: true });
        },
        setCapo(id, capo) {
          const song = get().song;
          const track = song.tracks.find((t) => t.id === id);
          if (!track) return "Track not found.";
          const minFret = track.notes.reduce((m, n) => Math.min(m, n.fret), Infinity);
          if (capo > minFret) {
            return `This track plays fret ${minFret} (or open strings), so a capo above fret ${minFret} would make it unplayable.`;
          }
          const next: Song = { ...song, tracks: song.tracks.map((t) => (t.id === id ? { ...t, capo } : t)) };
          loadSong(next, get().settings, { dirty: true });
          return null;
        },

        addFingerNumbers(trackId) {
          const rep = applyFingering(
            get().song,
            trackId,
            "fingers-only" satisfies FingeringMode,
            toEnginePreferences(get().fingeringPrefs),
          );
          editSong(withTrack(get().song, rep.track), "finger numbers");
          set((s) => ({ view: { ...s.view, labelMode: "finger" } }));
          notify({
            kind: "info",
            message: `Added finger numbers to ${rep.fingered} fretted note${rep.fingered === 1 ? "" : "s"}. Fret positions are unchanged.`,
          });
        },
        replaceTrack(track, label) {
          editSong(withTrack(get().song, track), label);
        },
        setEventPositions(trackId, noteIds, notes) {
          const track = get().song.tracks.find((t) => t.id === trackId);
          if (!track) return;
          editSong(withTrack(get().song, setEventPositions(track, noteIds, notes)), "note position");
        },
        loadExercise(song, practice) {
          const s = get();
          // Keep the original project (only the first time, so chained exercises return home).
          const back =
            s.exerciseReturn ??
            ({
              projectId: s.projectId,
              projectName: s.projectName,
              createdAt: s.createdAt,
              song: s.song,
              settings: s.settings,
              dirty: s.dirty,
              undo: s.undo,
            } satisfies NonNullable<State["exerciseReturn"]>);
          const settings: PracticeSettings = { ...defaultPracticeSettings(song), metronome: true, countIn: true };
          loadSong(song, settings, {
            projectId: null,
            projectName: song.title,
            createdAt: Date.now(),
            dirty: false,
            exerciseReturn: back,
          });
          if (practice) sessionTracker.start(practice);
          else void sessionTracker.finish();
        },
        returnFromExercise() {
          const back = get().exerciseReturn;
          if (!back) return;
          void sessionTracker.finish();
          loadSong(back.song, back.settings, {
            projectId: back.projectId,
            projectName: back.projectName,
            createdAt: back.createdAt,
            dirty: back.dirty,
            exerciseReturn: null,
          });
          set({ undo: back.undo });
        },
        setFingeringPrefs(patch) {
          set((s) => ({ fingeringPrefs: { ...s.fingeringPrefs, ...patch } }));
        },
        undoLast() {
          const u = get().undo;
          if (!u) return;
          editSong(u.song, "undo");
          set({ undo: null });
          notify({ kind: "info", message: `Undid ${u.label}.` });
        },

        async importFile(file) {
          set({ busy: true });
          try {
            const lower = file.name.toLowerCase();
            if (lower.endsWith(".json") || lower.endsWith(".fretscape")) {
              const project = parseProjectFile(await file.text());
              loadSong(project.song, project.settings, {
                projectId: null,
                projectName: project.name,
                createdAt: Date.now(),
                dirty: true,
              });
              notify({ kind: "info", message: `Imported project "${project.name}". Save to keep it in this browser.` });
              return;
            }
            // Parsing (alphaTab, MIDI + fingering, ASCII tab) runs in a Web Worker.
            const kind = importKindFor(file.name);
            const { song, warnings } = await parseInWorker(
              kind === "ascii"
                ? { kind, fileName: file.name, text: await file.text() }
                : { kind: kind === "project" ? "score" : kind, fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) },
            );
            loadSong(song, defaultPracticeSettings(song), {
              projectId: null,
              projectName: song.title,
              createdAt: Date.now(),
              dirty: true,
            });
            notify({ kind: "info", message: `Imported "${song.title}" (${song.tracks.length} track${song.tracks.length === 1 ? "" : "s"}).` });
            for (const w of warnings) notify({ kind: "warning", message: w });
          } catch (e) {
            notify({ kind: "error", message: e instanceof Error ? e.message : "Import failed." });
          } finally {
            set({ busy: false });
          }
        },
        importAsciiTab(text, name = "Pasted tab") {
          try {
            const { song, warnings } = parseAsciiTab(text, name);
            loadSong(song, defaultPracticeSettings(song), {
              projectId: null,
              projectName: song.title,
              createdAt: Date.now(),
              dirty: true,
            });
            notify({ kind: "info", message: `Imported "${song.title}" (${song.measures.length} bars).` });
            for (const w of warnings) notify({ kind: "warning", message: w });
            return true;
          } catch (e) {
            notify({ kind: "error", message: e instanceof Error ? e.message : "Could not read the tab." });
            return false;
          }
        },
        loadDemo() {
          const song = createDemoSong();
          loadSong(song, defaultPracticeSettings(song), {
            projectId: null,
            projectName: song.title,
            createdAt: Date.now(),
            dirty: false,
          });
        },
        async saveProject(name) {
          const s = get();
          const project: Project = {
            id: s.projectId ?? newProjectId(),
            name: (name ?? s.projectName).trim() || s.song.title,
            createdAt: s.createdAt,
            updatedAt: Date.now(),
            song: s.song,
            settings: s.settings,
          };
          try {
            const saved = await projectRepository().save(project);
            set({ projectId: saved.id, projectName: saved.name, dirty: false });
            notify({ kind: "info", message: `Saved "${saved.name}".` });
          } catch (e) {
            notify({ kind: "error", message: `Could not save: ${e instanceof Error ? e.message : String(e)}` });
          }
        },
        async openProject(id) {
          try {
            const p = await projectRepository().load(id);
            loadSong(p.song, p.settings, { projectId: p.id, projectName: p.name, createdAt: p.createdAt, dirty: false });
          } catch (e) {
            notify({ kind: "error", message: e instanceof Error ? e.message : "Could not open project." });
          }
        },
        exportProjectJson() {
          const s = get();
          const project: Project = {
            id: s.projectId ?? newProjectId(),
            name: s.projectName,
            createdAt: s.createdAt,
            updatedAt: Date.now(),
            song: s.song,
            settings: s.settings,
          };
          const safe = s.projectName.replace(/[^\w\- ]+/g, "").trim() || "project";
          return { fileName: `${safe}.fretscape.json`, text: serializeProject(project) };
        },
        setProjectName(name) {
          set({ projectName: name, dirty: true });
        },
        dismissNotice(i) {
          set((s) => ({ notices: s.notices.filter((_, idx) => idx !== i) }));
        },
        setView(patch) {
          set((s) => ({ view: { ...s.view, ...patch } }));
          if (patch.soundBank) void getController().engine.setSoundBank?.(patch.soundBank);
        },
      };
    },
    {
      name: "fretscape:view",
      version: 1,
      // Only per-user view preferences live in localStorage; projects live in IndexedDB.
      partialize: (s) => ({ view: s.view, fingeringPrefs: s.fingeringPrefs }),
      merge: (persisted, current) => {
        const p = persisted as { view?: Partial<ViewSettings>; fingeringPrefs?: Partial<FingeringUiPrefs> } | undefined;
        return {
          ...current,
          view: { ...DEFAULT_VIEW, ...(p?.view ?? {}) },
          fingeringPrefs: { ...DEFAULT_FINGERING_UI, ...(p?.fingeringPrefs ?? {}) },
        };
      },
    },
  ),
);
