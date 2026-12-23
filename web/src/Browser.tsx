import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowsClockwiseIcon,
  CaretRightIcon,
  CaretUpIcon,
  CheckIcon,
  CircleNotchIcon,
  ClipboardTextIcon,
  CopyIcon,
  DownloadIcon,
  DownloadSimpleIcon,
  DotsThreeIcon,
  EyeIcon,
  FileZipIcon,
  FingerprintIcon,
  FolderOpenIcon,
  HouseIcon,
  InfoIcon,
  KeyIcon,
  LinkIcon,
  ListIcon,
  MagnifyingGlassIcon,
  PaletteIcon,
  PauseIcon,
  PencilSimpleIcon,
  PlayIcon,
  ProhibitIcon,
  ScissorsIcon,
  ShareIcon,
  ShareNetworkIcon,
  SlidersHorizontalIcon,
  SquaresFourIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { AccessDialog } from "@/components/access-dialog";
import { ActivityScreen } from "@/components/activity-screen";
import { Sidebar } from "@/components/app-sidebar";
import {
  CreateContextItems,
  type CreateActions,
} from "@/components/create-menu";
import { FileInfoDialog } from "@/components/file-info-dialog";
import { MembersScreen } from "@/components/members-screen";
import { PreviewOverlay } from "@/components/preview-overlay";
import { SettingsScreen } from "@/components/settings-screen";
import { ShareDialog } from "@/components/share-dialog";
import { SharesScreen } from "@/components/shares-screen";
import { Thumbnail } from "@/components/thumbnail";
import { TrashScreen } from "@/components/trash-screen";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  FADE_MS,
  INTERACTIVE_SELECTOR,
  useBoxSelect,
} from "@/lib/box-select";
import {
  colorHex,
  colorLabel,
  COLORS,
  frameClasses,
  panelClasses,
  type ColorId,
} from "@/lib/colors";
import {
  clearDragGhost,
  dropEntries,
  installDragGhost,
  readEntries,
} from "@/lib/dnd";
import {
  canThumb,
  categoryLabel,
  childLabel,
  displayName,
  entryKind,
  entryPerms,
  formatRelativeTime,
  shortName,
} from "@/lib/files";
import {
  clearTransfers,
  updateTransfers,
  useTransfers,
} from "@/lib/transfers";
import { Empty } from "./App";
import {
  api,
  ApiError,
  type ChildCount,
  formatSize,
  joinPath,
  parentOf,
  type Entry,
  type Job,
  type PermSet,
  type Space,
  type User,
} from "./api";
import { runPool, uploadFile, type UploadProgress } from "./upload";

/** rowHeight mirrors the list row height (h-12); headerHeight the group labels. */
const rowHeight = 48;
const headerHeight = 36;

type SortKey = "name" | "size" | "modified";
type SortDir = "asc" | "desc";
type View = "list" | "grid";
type GroupBy = "none" | "type" | "date";

/** Grid tile sizes as a fixed set, the way a desktop explorer offers small /
 *  medium / large rather than a continuous slider. `icon` is a literal class so
 *  Tailwind keeps it in the build. */
type GridSize = { min: string; icon: string; label: string };
const GRID_SIZES: GridSize[] = [
  { min: "7rem", icon: "size-12", label: "Small" },
  { min: "10rem", icon: "size-16", label: "Medium" },
  { min: "14rem", icon: "size-20", label: "Large" },
];

const TYPE_ORDER = [
  "Folders",
  "Images",
  "Documents",
  "Spreadsheets",
  "Presentations",
  "Videos",
  "Audio",
  "Archives",
  "Code",
  "Other",
];
const DATE_ORDER = [
  "Today",
  "Yesterday",
  "Earlier this week",
  "Earlier this month",
  "Older",
];

const SETTINGS_KEY = "bytewing-view";

type Settings = {
  view: View;
  gridSize: number;
  group: GroupBy;
  sortKey: SortKey;
  sortDir: SortDir;
};

function loadSettings(): Settings {
  const fallback: Settings = {
    view: "list",
    gridSize: 1,
    group: "none",
    sortKey: "name",
    sortDir: "asc",
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      view: (["list", "grid"] as View[]).includes(p.view!)
        ? p.view!
        : fallback.view,
      gridSize:
        Number.isInteger(p.gridSize) &&
        p.gridSize! >= 0 &&
        p.gridSize! < GRID_SIZES.length
          ? p.gridSize!
          : fallback.gridSize,
      group: (["none", "type", "date"] as GroupBy[]).includes(p.group!)
        ? p.group!
        : fallback.group,
      sortKey: (["name", "size", "modified"] as SortKey[]).includes(p.sortKey!)
        ? p.sortKey!
        : fallback.sortKey,
      sortDir: p.sortDir === "desc" ? "desc" : "asc",
    };
  } catch {
    return fallback;
  }
}

type ClickIntent = "replace" | "toggle" | "range";

type Screen =
  | "files"
  | "trash"
  | "shared"
  | "shared-with-me"
  | "members"
  | "settings"
  | "activity";

const SCREENS: readonly string[] = [
  "files",
  "trash",
  "shared",
  "shared-with-me",
  "members",
  "settings",
  "activity",
];

function parseLocation(): { screen: Screen; path: string | null } {
  const q = new URLSearchParams(window.location.search);
  const p = q.get("path");
  if (p && p.startsWith("/")) return { screen: "files", path: p };
  const s = q.get("screen");
  if (s && (SCREENS as readonly string[]).includes(s))
    return { screen: s as Screen, path: null };
  return { screen: "files", path: null };
}

type EntryActions = {
  select: (entry: Entry, intent: ClickIntent) => void;
  open: (entry: Entry) => void;
  goToOriginal: (entry: Entry) => void;
  completeReveal: () => void;
  download: (entry: Entry) => void;
  downloadZip: (entry: Entry) => void;
  checksum: (entry: Entry) => void;
  info: (entry: Entry) => void;
  extract: (entry: Entry) => void;
  share: (entry: Entry) => void;
  manageAccess: (entry: Entry) => void;
  copy: (entry: Entry) => void;
  cut: (entry: Entry) => void;
  paste: () => void;
  pasteRef: () => void;
  rename: (entry: Entry) => void;
  commitRename: (entry: Entry, name: string) => void;
  cancelRename: () => void;
  remove: (entry: Entry) => void;
  contextTarget: (entry: Entry) => void;
  setColor: (entry: Entry, color: ColorId | null) => void;
  // Drag-to-move: dragPaths is what a drag starting on an entry carries (the
  // selection, or just that entry); moveInto drops those paths into a folder.
  dragPaths: (entry: Entry) => string[];
  moveInto: (dirPath: string, dirName: string, paths: string[]) => void;
  dropTarget: string | null;
  setDropTarget: (path: string | null) => void;
};

type RowContext = {
  actions: RefObject<EntryActions>;
  perms: PermSet;
  showLocation: boolean;
  canPaste: boolean;
  canPasteRef: boolean;
  canManageAccess: boolean;
  tileSize: GridSize;
  renamingPath: string | null;
  focusEntry: (path: string | null) => void;
  hasSelection: boolean;
};

const AUTO_REFRESH_MS = 30_000;
// min gap after coming back to the tab
const AUTO_REFRESH_MIN_GAP_MS = 5_000;

/** MOVE_MIME marks an in-app drag so it is told apart from an OS file drag (an
 *  upload). The payload is the JSON array of paths being moved. */
const MOVE_MIME = "application/x-bytewing-move";

/** Clipboard holds entries cut or copied, waiting to be pasted into a folder. */
type Clipboard = { mode: "copy" | "cut"; entries: Entry[] };

const ALL_PERMS: PermSet = {
  read: true,
  write: true,
  delete: true,
  share: true,
  manage: true,
};
const NO_PERMS: PermSet = {
  read: false,
  write: false,
  delete: false,
  share: false,
  manage: false,
};

/** TrackedJob follows a background copy, extraction or download the interface is
 *  polling. bytesDone/Total and the sample fields let the panel show a live
 *  transfer rate, computed from the change between two polls. */
type TrackedJob = {
  id: number;
  name: string;
  status: Job["status"];
  progress: number;
  kind: "copy" | "extract" | "fetch";
  bytesDone: number;
  bytesTotal: number;
  sampledAt: number; // ms timestamp of the sample bytesDone was read at
  speed: number; // bytes/sec, smoothed; 0 until a rate can be measured
};

function newTracked(
  job: Job,
  kind: TrackedJob["kind"],
  name: string,
): TrackedJob {
  return {
    id: job.id,
    name,
    status: job.status,
    progress: job.progress,
    kind,
    bytesDone: job.bytes_done,
    bytesTotal: job.bytes_total,
    sampledAt: Date.now(),
    speed: 0,
  };
}

type Group = { key: string; label: string; entries: Entry[] };
type ListItem =
  | { type: "header"; id: string; label: string; count: number }
  | { type: "entry"; entry: Entry };

type DialogState =
  | { kind: "new-folder" }
  | { kind: "fetch-url" }
  | { kind: "delete"; entries: Entry[] }
  | { kind: "share"; entry: Entry }
  | { kind: "access"; entry: Entry }
  | { kind: "info"; entry: Entry };

export function Browser({
  user,
  onSignedOut,
}: {
  user: User;
  onSignedOut: () => void;
}) {
  const homePath = user.is_admin ? "/" : `/members/${user.username}`;
  const [initialLocation] = useState(parseLocation);
  const [path, setPath] = useState(() => initialLocation.path ?? homePath);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [space, setSpace] = useState<Space | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(() => loadSettings().view);
  const [gridSize, setGridSize] = useState(() => loadSettings().gridSize);
  const [group, setGroup] = useState<GroupBy>(() => loadSettings().group);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>(() => {
    const s = loadSettings();
    return { key: s.sortKey, dir: s.sortDir };
  });
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  // focus separate from selection
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);
  const focusEntry = useCallback((p: string | null) => {
    setFocusPath(p);
    setFocusSeq((n) => n + 1);
  }, []);
  const [screen, setScreen] = useState<Screen>(() => initialLocation.screen);
  const [navOpen, setNavOpen] = useState(false);
  const [preview, setPreview] = useState<Entry | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [inlinePreview, setInlinePreview] = useState(false);
  const [objectStorage, setObjectStorage] = useState(false);
  const [urlFetch, setUrlFetch] = useState(false);
  const [minPasswordLength, setMinPasswordLength] = useState(10);
  const [counts, setCounts] = useState<Record<string, ChildCount | null>>({});
  const [version, setVersion] = useState("");
  const [sharedPaths, setSharedPaths] = useState<Set<string>>(() => new Set());
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<Entry[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const searchSeq = useRef(0);
  const [jobs, setJobs] = useState<TrackedJob[]>([]);
  // What the caller may do in the current folder, used to show only the actions
  // they can perform. An admin holds everything; the server stays the authority.
  const [perms, setPerms] = useState<PermSet>(
    user.is_admin ? ALL_PERMS : NO_PERMS,
  );

  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  // One controller per in-flight or queued upload, so the panel's cancel
  // button stops the bytes now rather than letting the queue drain.
  const uploadControllers = useRef(new Map<string, AbortController>());
  const pathRef = useRef(path);
  pathRef.current = path;
  const lastRefreshAt = useRef(Date.now());
  const revealRef = useRef<{ dir: string; path: string } | null>(null);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTransfers();
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        view,
        gridSize,
        group,
        sortKey: sort.key,
        sortDir: sort.dir,
      }),
    );
  }, [view, gridSize, group, sort]);

  const clearSelection = useCallback(() => {
    setSelection(new Set());
    setAnchor(null);
    setFocusPath(null);
  }, []);

  useEffect(() => {
    if (focusPath) return;
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.closest("[data-entry-path]")) el.blur();
  }, [focusPath]);

  const selectionRef = useRef(selection);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  /**
   * selectBox applies a box-selection frame, ignoring frames that repeat the
   * selection it already holds.
   */
  const selectBox = useCallback((paths: string[]) => {
    const cur = selectionRef.current;
    if (cur.size === paths.length && paths.every((path) => cur.has(path)))
      return;
    const next = new Set(paths);
    selectionRef.current = next;
    setSelection(next);
    setAnchor(paths.length > 0 ? paths[paths.length - 1]! : null);
  }, []);

  const boxRect = useRef<HTMLDivElement>(null);

  // box select covers the whole browse area, breadcrumb bar included
  const box = useBoxSelect({
    snapshot: () => [...selection],
    apply: selectBox,
    overlay: boxRect,
  });

  // load fetches a folder's listing. A silent load refreshes the entries in
  // place without the loading spinner — used while uploading, where flashing the
  // whole list to a spinner after every file reads as flicker. React reconciles
  // the rows by path, so a silent refresh updates only what changed.
  const load = useCallback(
    async (target: string, opts?: { silent?: boolean }) => {
      const silent = opts?.silent ?? false;
      if (!silent) setLoading(true);
      setError("");
      try {
        const listing = await api.list(target);
        setEntries(listing.entries);
        lastRefreshAt.current = Date.now();
        const reveal = revealRef.current;
        if (reveal && reveal.dir === target) {
          revealRef.current = null;
          setSelection(new Set([reveal.path]));
          setAnchor(reveal.path);
          focusEntry(reveal.path);
        }
      } catch (err) {
        if (silent) return; // a transient refresh failure must not blank the view
        setEntries([]);
        setError(
          err instanceof ApiError ? err.message : "Could not read this folder.",
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [focusEntry],
  );

  const refreshSpace = useCallback(async () => {
    try {
      setSpace(await api.space());
    } catch {
      // The gauge is informational; its absence must not break browsing.
    }
  }, []);

  const refreshShares = useCallback(async () => {
    try {
      const { shares } = await api.listShares();
      setSharedPaths(new Set(shares.map((s) => s.path)));
    } catch {
      // The share badges are a hint; failing to load them must not break browsing.
    }
  }, []);

  useEffect(() => {
    // Navigating shows the spinner, never the previous folder: same-folder
    // refreshes stay silent and update in place (see load's silent mode).
    setEntries([]);
    setCounts({});
    void load(path);
    clearSelection();
    setPreview(null);
    setRenaming(null);
    setFocusPath(null);
  }, [path, load, clearSelection]);

  // auto refresh, skipped when tab is hidden
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      if (Date.now() - lastRefreshAt.current < AUTO_REFRESH_MIN_GAP_MS) return;
      void load(pathRef.current, { silent: true });
    };
    const onWake = () => {
      if (!document.hidden) refresh();
    };
    const tick = window.setInterval(refresh, AUTO_REFRESH_MS);
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [load]);

  const firstLocation = useRef(true);
  useEffect(() => {
    const want =
      screen === "files"
        ? `?path=${encodeURIComponent(path)}`
        : `?screen=${screen}`;
    if (window.location.search === want) {
      firstLocation.current = false;
      return;
    }
    if (firstLocation.current) {
      firstLocation.current = false;
      window.history.replaceState(null, "", want);
    } else {
      window.history.pushState(null, "", want);
    }
  }, [screen, path]);

  useEffect(() => {
    function onPop() {
      const loc = parseLocation();
      setQuery("");
      setPreview(null);
      clearSelection();
      if (loc.screen === "files") {
        setScreen("files");
        if (loc.path) setPath(loc.path);
      } else {
        setScreen(loc.screen);
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [clearSelection]);

  useEffect(() => {
    void refreshSpace();
  }, [refreshSpace]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  // Load the caller's permissions for the folder being browsed. Admins hold
  // everything, so they skip the round trip entirely.
  useEffect(() => {
    if (user.is_admin) return;
    if (screen !== "files") return;
    let live = true;
    api
      .effectivePermissions(path)
      .then((p) => live && setPerms(p))
      .catch(() => live && setPerms(NO_PERMS));
    return () => {
      live = false;
    };
  }, [path, screen, user.is_admin]);

  useEffect(() => {
    // Whether files render in place depends on the instance serving them
    // inline, which only a separate content origin does.
    api
      .config()
      .then((c) => {
        setInlinePreview(c.inline_preview);
        setObjectStorage(c.object_storage);
        setUrlFetch(c.url_fetch);
        setMinPasswordLength(c.min_password_length);
        setVersion(c.version);
      })
      .catch(() => undefined);
  }, []);

  // Refresh which files are shared on entering the files view, so a link
  // revoked in the Shared section clears its badge on return.
  useEffect(() => {
    if (screen === "files") void refreshShares();
  }, [screen, refreshShares]);

  // The search box runs a recursive, server-side search from the current folder,
  // debounced. An empty query returns to the ordinary listing; a stale request's
  // result is dropped by comparing the sequence it was issued under.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.search(trimmed, path);
        if (searchSeq.current === seq) {
          setSearchResults(res.results);
          setSearchTruncated(res.truncated);
        }
      } catch {
        if (searchSeq.current === seq) {
          setSearchResults([]);
          setSearchTruncated(false);
        }
      } finally {
        if (searchSeq.current === seq) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, path]);

  // runUpload sends a batch to target/<name>, where a name may be a bare file
  // name or a nested path. One queue and one progress path serve a plain import,
  // a picked folder, and a dropped folder alike. Up to maxFiles files fly at
  // once, each with its own concurrent parts, so a batch saturates the link
  // instead of queueing behind one big file.
  const runUpload = useCallback(
    async (items: { file: File; name: string }[], target: string) => {
      if (items.length === 0) return;
      if (!mounted.current) return;
      const queued = items.map(({ file, name }) => {
        const id = crypto.randomUUID();
        const controller = new AbortController();
        uploadControllers.current.set(id, controller);
        return { id, file, name, signal: controller.signal };
      });
      const maxFiles = 3;

      // Show the whole batch at once, as a queue, so someone sees every file
      // they meant to send rather than only the one in flight.
      updateTransfers((current) => [
        ...current,
        ...queued.map(({ id, name, file }) => ({
          id,
          name,
          sent: 0,
          total: file.size,
          status: "queued" as const,
        })),
      ]);

      // Reflecting each finished file with its own reload flickers on a big
      // batch, so refreshes are coalesced: at most one every so often during the
      // run, plus a guaranteed one at the end. Both are silent — no spinner.
      let lastRefresh = 0;
      const refresh = (force: boolean) => {
        const now = performance.now();
        if (!force && now - lastRefresh < 800) return;
        lastRefresh = now;
        void refreshSpace();
        if (pathRef.current === target) void load(target, { silent: true });
      };

      // Files complete in whatever order they finish; the panel rows are
      // keyed by id, and the refresh is time-coalesced, so order is irrelevant.
      const uploads = queued.map(({ id, file, name, signal }) => async () => {
        const update = (patch: Partial<UploadProgress>) =>
          updateTransfers((current) =>
            current.map((t) => (t.id === id ? { ...t, ...patch } : t)),
          );

        // A queued file cancelled before its turn never touches the network.
        if (signal.aborted) {
          update({ status: "cancelled", speed: 0 });
          uploadControllers.current.delete(id);
          return;
        }
        update({ status: "uploading" });
        try {
          await uploadFile(
            file,
            joinPath(target, name),
            (sent, speed) => update({ sent, speed }),
            signal,
          );
          update({ status: "done", sent: file.size, speed: 0 });
        } catch (err) {
          // An abort is a decision, not a failure: it reads as cancelled,
          // never as an error. The abandoned server session expires on its
          // own, exactly as if the tab had closed mid-upload.
          if (
            signal.aborted ||
            (err instanceof DOMException && err.name === "AbortError")
          ) {
            update({ status: "cancelled", speed: 0 });
          } else {
            update({
              status: "error",
              error: err instanceof Error ? err.message : "failed",
            });
          }
        } finally {
          uploadControllers.current.delete(id);
        }

        refresh(false);
      });
      await runPool(uploads, maxFiles);
      refresh(true);
    },
    [load, refreshSpace],
  );

  // uploadTree uploads files whose names carry a relative path, creating the
  // directories they need first — MkdirAll makes parents, and an existing one is
  // simply merged into. Backs both the folder picker and a dropped folder.
  const uploadTree = useCallback(
    async (items: { file: File; name: string }[]) => {
      if (items.length === 0) return;
      const target = path;
      const dirs = new Set<string>();
      for (const { name } of items) {
        const cut = name.lastIndexOf("/");
        if (cut > 0) dirs.add(name.slice(0, cut));
      }
      for (const dir of dirs) {
        try {
          await api.mkdir(joinPath(target, dir));
        } catch {
          // An existing directory is fine — the tree is being merged into it.
        }
      }
      await runUpload(items, target);
    },
    [path, runUpload],
  );

  // Queued rows flip to cancelled at once instead of waiting for their turn;
  // the runUpload loop sees the aborted signal and skips them without any
  // network traffic. In-flight rows flip when their abort lands a moment later.
  const markQueuedCancelled = useCallback((ids: Set<string> | null) => {
    updateTransfers((current) =>
      current.map((t) =>
        t.status === "queued" && (!ids || ids.has(t.id))
          ? { ...t, status: "cancelled" as const, speed: 0 }
          : t,
      ),
    );
  }, []);

  // cancelTransfers aborts every in-flight request; queued files cancel
  // without any network traffic.
  const cancelTransfers = useCallback(() => {
    for (const controller of uploadControllers.current.values())
      controller.abort();
    uploadControllers.current.clear();
    markQueuedCancelled(null);
  }, [markQueuedCancelled]);

  // cancelTransfer stops one file: an in-flight request aborts on the spot,
  // a queued one flips at once. The runUpload loop folds both into the
  // 'cancelled' state.
  const cancelTransfer = useCallback(
    (id: string) => {
      uploadControllers.current.get(id)?.abort();
      uploadControllers.current.delete(id);
      markQueuedCancelled(new Set([id]));
    },
    [markQueuedCancelled],
  );

  const upload = useCallback(
    (files: FileList) =>
      runUpload(
        Array.from(files).map((file) => ({ file, name: file.name })),
        path,
      ),
    [path, runUpload],
  );

  // importFolder recreates a picked directory tree: the browser hands us a flat
  // list where each file carries its path relative to the chosen folder.
  const importFolder = useCallback(
    (files: FileList) =>
      uploadTree(
        Array.from(files).map((file) => ({
          file,
          name:
            (file as unknown as { webkitRelativePath?: string })
              .webkitRelativePath || file.name,
        })),
      ),
    [uploadTree],
  );

  // dropUpload handles a drag-and-drop, descending into any dropped folders via
  // the entries captured in the drop handler. Unlike the folder picker, this
  // needs no native "upload everything from this folder?" confirmation.
  const dropUpload = useCallback(
    async (entries: FileSystemEntry[]) => {
      const dropped = await readEntries(entries);
      await uploadTree(dropped.map(({ file, path: name }) => ({ file, name })));
    },
    [uploadTree],
  );

  const createActions = useMemo<CreateActions>(
    () => ({
      newFolder: () => {
        setNavOpen(false);
        setDialog({ kind: "new-folder" });
      },
      importFiles: () => {
        setNavOpen(false);
        fileInput.current?.click();
      },
      importFolder: () => {
        setNavOpen(false);
        dirInput.current?.click();
      },
      fetchUrl: () => {
        setNavOpen(false);
        setDialog({ kind: "fetch-url" });
      },
      canFetchUrl: urlFetch,
    }),
    [urlFetch],
  );

  // Stable so the sidebar can skip re-renders it did not ask for.
  const goHome = useCallback(() => {
    setScreen("files");
    setPath(homePath);
    setQuery("");
  }, [homePath]);
  const goTrash = useCallback(() => setScreen("trash"), []);
  const goShared = useCallback(() => setScreen("shared"), []);
  const goSharedWithMe = useCallback(() => setScreen("shared-with-me"), []);
  const goMembers = useCallback(() => setScreen("members"), []);
  const goActivity = useCallback(() => setScreen("activity"), []);
  const goSettings = useCallback(() => setScreen("settings"), []);

  // In search mode the listing is the server's results (which span folders);
  // otherwise it is the current folder's entries.
  const inSearch = query.trim().length > 0;
  const matched = useMemo(
    () => (inSearch ? (searchResults ?? []) : entries),
    [inSearch, searchResults, entries],
  );

  useEffect(() => {
    if (inSearch) return;
    const pending = entries.filter(
      (e) => e.is_dir && counts[e.path] === undefined,
    );
    if (pending.length === 0) return;
    let live = true;
    void runPool(
      pending.map((entry) => async () => {
        try {
          const c = await api.count(entry.path);
          if (live) setCounts((cur) => ({ ...cur, [entry.path]: c }));
        } catch {
          if (live) setCounts((cur) => ({ ...cur, [entry.path]: null }));
        }
      }),
      6,
    );
    return () => {
      live = false;
    };
  }, [entries, counts, inSearch]);

  const groups = useMemo(
    () => buildGroups(matched, group, sort),
    [matched, group, sort],
  );
  const ordered = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
  const listRows = useMemo(() => flattenGroups(groups), [groups]);
  const selected = useMemo(
    () => ordered.filter((e) => selection.has(e.path)),
    [ordered, selection],
  );
  // Arrow-key navigation walks every file, not just previewable ones: any
  // file can be the open preview, including ones with no inline rendering.
  const previewSiblings = useMemo(
    () => ordered.filter((e) => !e.is_dir),
    [ordered],
  );

  const download = useCallback(async (entry: Entry) => {
    try {
      const { url } = await api.downloadLink(entry.path);
      // Force an attachment: the signed link serves previewable types inline,
      // which is what the preview overlay wants but not a Download click.
      window.location.href =
        url + (url.includes("?") ? "&" : "?") + "download=1";
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Could not build a download link.",
      );
    }
  }, []);

  // downloadZip streams several items or a folder as a single archive.
  const downloadZip = useCallback(async (entries: Entry[]) => {
    if (entries.length === 0) return;
    try {
      const { url } = await api.bundleLink(entries.map((e) => e.path));
      window.location.href = url;
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Could not build the download.",
      );
    }
  }, []);

  // checksum computes (or reuses) a file's SHA-256 and copies it. Hashing runs
  // as a background job, so a large file is polled rather than awaited inline.
  const checksum = useCallback(async (entry: Entry) => {
    const id = toast.loading(`Getting SHA-256 of “${entry.name}”…`);
    try {
      const res = await api.checksum(entry.path);
      let sum = res.checksum;
      if (!sum && res.job) {
        let job = res.job;
        for (
          let i = 0;
          i < 900 && (job.status === "pending" || job.status === "running");
          i++
        ) {
          await new Promise((r) => setTimeout(r, 800));
          job = await api.getJob(job.id);
        }
        if (job.status !== "done")
          throw new Error("checksum job did not finish");
        sum = (await api.checksum(entry.path)).checksum;
      }
      if (!sum) throw new Error("no checksum returned");
      await navigator.clipboard.writeText(sum.hash);
      const note = sum.source === "client" ? " · hashed in-browser" : "";
      toast.success("SHA-256 copied to clipboard", {
        id,
        description: sum.hash + note,
      });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Could not compute the checksum.",
        { id },
      );
    }
  }, []);

  // extract unpacks a ZIP into a new folder beside it. It always runs in the
  // background, so it joins the same job panel a background copy uses.
  const extract = useCallback(async (entry: Entry) => {
    try {
      const { job } = await api.extract(entry.path);
      const name = entry.name.replace(/\.zip$/i, "");
      setJobs((cur) => [
        ...cur.filter((j) => j.id !== job.id),
        newTracked(job, "extract", name),
      ]);
      toast("Extracting in the background…");
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : `Could not extract “${entry.name}”`,
      );
    }
  }, []);

  const selectEntry = useCallback(
    (entry: Entry, intent: ClickIntent) => {
      setSelection((current) => {
        const next = new Set(current);
        if (intent === "toggle") {
          next.has(entry.path) ? next.delete(entry.path) : next.add(entry.path);
          return next;
        }
        if (intent === "range" && anchor) {
          const order = ordered.map((e) => e.path);
          const from = order.indexOf(anchor);
          const to = order.indexOf(entry.path);
          if (from !== -1 && to !== -1) {
            const [lo, hi] = from < to ? [from, to] : [to, from];
            return new Set(order.slice(lo, hi + 1));
          }
        }
        return new Set([entry.path]);
      });
      if (intent !== "range") setAnchor(entry.path);
    },
    [anchor, ordered],
  );

  const moveInto = useCallback(
    async (dirPath: string, dirName: string, paths: string[]) => {
      if (dirPath === "/members") {
        toast.error("The members folder is managed automatically.");
        return;
      }
      const targets = paths.filter(
        (p) =>
          p !== dirPath &&
          parentOf(p) !== dirPath &&
          !dirPath.startsWith(p + "/"),
      );
      if (targets.length === 0) return;
      // The moved items leave this folder at once; the silent refresh
      // reconciles whatever the server reports.
      const gone = new Set(targets);
      setEntries((cur) => cur.filter((e) => !gone.has(e.path)));
      clearSelection();
      const pending = toast.loading(
        targets.length > 1 ? `Moving ${targets.length} items…` : "Moving…",
      );
      let done = 0;
      for (const p of targets) {
        const name = p.slice(p.lastIndexOf("/") + 1);
        try {
          await api.move(p, joinPath(dirPath, name));
          done++;
        } catch (err) {
          toast.error(
            err instanceof ApiError ? err.message : `Could not move “${name}”`,
          );
        }
      }
      void load(path, { silent: true });
      void refreshSpace();
      if (done > 0) {
        toast.success(
          done > 1
            ? `Moved ${done} items to “${dirName}”`
            : `Moved to “${dirName}”`,
          {
            id: pending,
          },
        );
      } else {
        toast.dismiss(pending);
      }
    },
    [path, clearSelection, load, refreshSpace],
  );

  function cancelRename() {
    setRenaming(null);
  }

  function commitRename(entry: Entry, name: string) {
    setRenaming(null);
    const trimmed = name.trim();
    if (!trimmed || trimmed === entry.name) return;
    void renameEntry(entry, trimmed).catch((err) => {
      toast.error(
        err instanceof ApiError
          ? err.message
          : `Could not rename “${entry.name}”`,
      );
    });
  }

  const actions: EntryActions = {
    select: selectEntry,
    open: (entry) => {
      if (entry.is_dir) {
        setPath(entry.ref ?? entry.path);
        setQuery(""); // opening a folder leaves search and shows that folder
      } else setPreview(entry); // files always open the preview; the overlay
      // owns the download button, so nothing downloads unasked
    },
    goToOriginal: (entry) => {
      const target = entry.ref;
      if (!target) return; // not a reference
      const dir = parentOf(target);
      setQuery("");
      revealRef.current = { dir, path: target };
      if (dir === path) return; // completeReveal picks it up as the menu closes
      setPath(dir);
    },
    completeReveal: () => {
      const reveal = revealRef.current;
      if (!reveal) return;
      if (reveal.dir !== pathRef.current) return;
      if (!entries.some((e) => e.path === reveal.path)) return;
      revealRef.current = null;
      selectBox([reveal.path]);
      focusEntry(reveal.path);
    },
    download,
    downloadZip: (entry) => void downloadZip([entry]),
    checksum: (entry) => void checksum(entry),
    extract: (entry) => void extract(entry),
    share: (entry) => setDialog({ kind: "share", entry }),
    manageAccess: (entry) => setDialog({ kind: "access", entry }),
    info: (entry) => setDialog({ kind: "info", entry }),
    copy: (entry) =>
      setClipboard({ mode: "copy", entries: clipboardTargets(entry) }),
    cut: (entry) =>
      setClipboard({ mode: "cut", entries: clipboardTargets(entry) }),
    paste: () => void doPaste(),
    pasteRef: () => void doPasteRef(),
    rename: (entry) => setRenaming(entry.path),
    commitRename,
    cancelRename,
    remove: (entry) => setDialog({ kind: "delete", entries: [entry] }),
    contextTarget: (entry) => {
      if (!selection.has(entry.path)) selectEntry(entry, "replace");
    },
    setColor: (entry, color) => {
      const targets = clipboardTargets(entry);
      const previous = targets.map((e) => ({ path: e.path, color: e.color }));
      const paint = (c: string | undefined) =>
        setEntries((cur) =>
          cur.map((e) =>
            targets.some((t) => t.path === e.path) ? { ...e, color: c } : e,
          ),
        );
      paint(color ?? undefined);
      void Promise.all(targets.map((t) => api.setColor(t.path, color)))
        .then(() => void load(pathRef.current, { silent: true }))
        .catch((err) => {
          setEntries((cur) =>
            cur.map((e) => {
              const was = previous.find((p) => p.path === e.path);
              return was ? { ...e, color: was.color } : e;
            }),
          );
          toast.error(
            err instanceof ApiError
              ? err.message
              : "Could not set that colour.",
          );
        });
    },
    dragPaths: (entry) =>
      selection.has(entry.path) && selected.length > 0
        ? selected.map((e) => e.path)
        : [entry.path],
    moveInto,
    dropTarget,
    setDropTarget,
  };

  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // What copy/cut act on: the whole selection when the target is part of it,
  // otherwise just the one entry the menu was opened on.
  function clipboardTargets(entry: Entry): Entry[] {
    return selection.has(entry.path) && selected.length > 0
      ? selected
      : [entry];
  }

  // Paste the clipboard into the current folder, then clear it — pasting
  const doPaste = useCallback(async () => {
    if (!clipboard) return;
    if (path === "/members") {
      toast.error("The members folder is managed automatically.");
      return;
    }
    // Plan every name up front so the optimistic rows match what the server
    // creates. Moving an entry into the folder it already sits in is a no-op.
    const taken = new Set(entries.map((e) => e.name));
    const plan: { entry: Entry; name: string }[] = [];
    for (const entry of clipboard.entries) {
      if (clipboard.mode === "cut" && parentOf(entry.path) === path) continue;
      const name = freeName(entry.name, taken);
      taken.add(name);
      plan.push({ entry, name });
    }
    if (plan.length === 0) {
      setClipboard(null);
      return;
    }
    // The pasted rows appear at once with the source's metadata, and cut
    // entries leave this folder at once; the silent refresh reconciles
    // sizes, times and failures.
    const dests = new Map(
      plan.map(({ entry, name }) => [entry.path, joinPath(path, name)]),
    );
    setEntries((cur) => {
      const kept =
        clipboard.mode === "cut" ? cur.filter((e) => !dests.has(e.path)) : cur;
      return [
        ...kept,
        ...plan.map(({ entry, name }) => ({
          ...entry,
          path: dests.get(entry.path)!,
          name,
        })),
      ];
    });
    clearSelection();
    const pending = toast.loading(
      clipboard.mode === "copy"
        ? `Copying ${plan.length > 1 ? `${plan.length} items` : `“${plan[0]!.name}”`}…`
        : `Moving ${plan.length > 1 ? `${plan.length} items` : `“${plan[0]!.name}”`}…`,
    );
    let done = 0;
    let queued = 0;
    for (const { entry, name } of plan) {
      try {
        if (clipboard.mode === "copy") {
          const res = await api.copy(entry.path, joinPath(path, name));
          // A folder or a large file is copied in the background: follow the job
          // instead of counting it done now.
          if (res && "job" in res) {
            setJobs((cur) => [
              ...cur.filter((j) => j.id !== res.job.id),
              newTracked(res.job, "copy", name),
            ]);
            queued++;
          } else {
            done++;
          }
        } else {
          await api.move(entry.path, joinPath(path, name));
          done++;
        }
      } catch (err) {
        toast.error(
          err instanceof ApiError
            ? err.message
            : `Could not paste “${entry.name}”`,
        );
      }
    }
    setClipboard(null);
    void load(path, { silent: true });
    void refreshSpace();
    if (done > 0) {
      const verb = clipboard.mode === "copy" ? "Copied" : "Moved";
      toast.success(
        done > 1 ? `${verb} ${done} items` : `${verb} “${plan[0]!.name}”`,
        {
          id: pending,
        },
      );
    } else if (queued > 0) {
      toast(
        queued > 1
          ? `Copying ${queued} items in the background…`
          : "Copying in the background…",
        { id: pending },
      );
    } else {
      toast.dismiss(pending);
    }
  }, [clipboard, entries, path, clearSelection, load, refreshSpace]);

  const doPasteRef = useCallback(async () => {
    const src =
      clipboard?.mode === "copy" && clipboard.entries.length === 1
        ? clipboard.entries[0]!
        : null;
    if (!src) return;
    if (path === "/members") {
      toast.error("The members folder is managed automatically.");
      return;
    }
    const name = freeName(src.name, new Set(entries.map((e) => e.name)));
    const dest = joinPath(path, name);
    clearSelection();
    const pending = toast.loading(`Linking “${src.name}”…`);
    try {
      const created = await api.setReference(dest, src.path);
      setEntries((cur) => [...cur, created]);
      toast.success(`Linked “${src.name}”`, { id: pending });
    } catch (err) {
      toast.dismiss(pending);
      toast.error(
        err instanceof ApiError ? err.message : `Could not link “${src.name}”`,
      );
      return;
    }
    setClipboard(null);
    void load(path, { silent: true });
    void refreshSpace();
  }, [clipboard, entries, path, clearSelection, load, refreshSpace]);

  useEffect(() => {
    if (screen !== "files") return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      )
        return;
      if (dialog || preview) return;
      if (e.key === "Escape") {
        if (clipboard) setClipboard(null);
        else if (selected.length > 0) clearSelection();
        return;
      }
      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        setPath(parentOf(path));
        setQuery("");
        return;
      }
      if (e.key === "F2" && selected.length === 1) {
        const target = selected[0]!;
        const p = entryPerms(target, perms);
        if (p.write && p.delete) {
          e.preventDefault();
          setRenaming(target.path);
        }
        return;
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selected.length > 0
      ) {
        if (selected.every((en) => entryPerms(en, perms).delete)) {
          e.preventDefault();
          setDialog({ kind: "delete", entries: selected });
        }
        return;
      }
      // with no entry focused, default focus on first item
      const isArrow =
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight";
      if (isArrow || e.key === "Tab") {
        if (
          e.target instanceof Element &&
          e.target.closest("[data-entry-path]")
        )
          return;
        // keep noramal tab key usage
        if (
          e.key === "Tab" &&
          e.target instanceof Element &&
          e.target.closest('button, a, [role="button"]')
        )
          return;
        if (ordered.length === 0) return;
        e.preventDefault();
        focusEntry(ordered[0]!.path);
        return;
      }
      // ⌘⇧V pastes a reference
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "v" &&
        clipboard
      ) {
        if (clipboard.mode === "copy" && clipboard.entries.length === 1) {
          e.preventDefault();
          void doPasteRef();
        }
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === "a") {
        e.preventDefault();
        selectBox(ordered.map((en) => en.path));
      } else if (key === "c" && selected.length > 0) {
        e.preventDefault();
        setClipboard({ mode: "copy", entries: selected });
      } else if (key === "x" && selected.length > 0) {
        if (!selected.every((e) => entryPerms(e, perms).delete)) return;
        e.preventDefault();
        setClipboard({ mode: "cut", entries: selected });
      } else if (key === "v" && clipboard) {
        e.preventDefault();
        void doPaste();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    screen,
    selected,
    clipboard,
    doPaste,
    doPasteRef,
    dialog,
    preview,
    perms,
    ordered,
    selectBox,
    path,
    clearSelection,
    focusEntry,
  ]);

  // Follow background copies: while any job is unfinished, poll each until it
  // settles, then refresh the listing on success or report the failure. The
  // effect keys on whether work is outstanding, not on the jobs themselves, so
  // progress updates do not restart the interval.
  const hasActiveJobs = jobs.some(
    (j) => j.status === "pending" || j.status === "running",
  );
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = window.setInterval(() => {
      for (const tracked of jobsRef.current.filter(
        (j) => j.status === "pending" || j.status === "running",
      )) {
        api
          .getJob(tracked.id)
          .then((fresh) => {
            setJobs((cur) => {
              let changed = false;
              const next = cur.map((j) => {
                if (j.id !== tracked.id) return j;
                // Transfer rate from the change since the last sample. Only
                // update the rate when bytes actually advanced, so a stalled or
                // just-paused job keeps its last figure rather than dropping to 0.
                const now = Date.now();
                const dt = (now - j.sampledAt) / 1000;
                const advanced = fresh.bytes_done - j.bytesDone;
                const speed = dt > 0 && advanced > 0 ? advanced / dt : j.speed;
                if (
                  j.status === fresh.status &&
                  j.progress === fresh.progress &&
                  j.bytesDone === fresh.bytes_done &&
                  j.bytesTotal === fresh.bytes_total &&
                  speed === j.speed
                ) {
                  j.sampledAt = now;
                  return j;
                }
                changed = true;
                return {
                  ...j,
                  status: fresh.status,
                  progress: fresh.progress,
                  bytesDone: fresh.bytes_done,
                  bytesTotal: fresh.bytes_total,
                  sampledAt: now,
                  speed,
                };
              });
              return changed ? next : cur;
            });
            if (fresh.status === "done") {
              const done =
                tracked.kind === "extract"
                  ? "Extracted"
                  : tracked.kind === "fetch"
                    ? "Downloaded"
                    : "Copied";
              toast.success(`${done} “${tracked.name}”`);
              void load(pathRef.current, { silent: true });
              void refreshSpace();
            } else if (fresh.status === "failed") {
              const verb =
                tracked.kind === "extract"
                  ? "extract"
                  : tracked.kind === "fetch"
                    ? "download"
                    : "copy";
              toast.error(
                `Could not ${verb} “${tracked.name}”${fresh.error ? `: ${fresh.error}` : ""}`,
              );
            }
          })
          .catch(() => {
            // A transient poll failure is ignored; the next tick retries.
          });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveJobs, load, refreshSpace]);

  async function createFolder(name: string) {
    const folderPath = joinPath(path, name);
    // The folder appears at once; the silent refresh fills in the details.
    // A failure propagates to the dialog, which shows it inline — the
    // refresh in the finally rolls the optimistic row back out.
    setEntries((cur) => [
      ...cur,
      {
        path: folderPath,
        name,
        size: 0,
        mod_time: new Date().toISOString(),
        is_dir: true,
      },
    ]);
    try {
      await api.mkdir(folderPath);
    } finally {
      void load(path, { silent: true });
    }
    toast.success(`Folder “${name}” created`);
  }

  // fetchFromUrl asks the server to download a URL into the current folder. It
  // runs in the background, joining the same job panel as a copy or extraction.
  async function fetchFromUrl(url: string) {
    const { job } = await api.fetchUrl(url, path);
    // A readable name for the panel: the URL's last path segment, or its host.
    let name = url;
    try {
      const u = new URL(url);
      name = u.pathname.split("/").filter(Boolean).pop() || u.host;
    } catch {
      // keep the raw URL as the label
    }
    setJobs((cur) => [
      ...cur.filter((j) => j.id !== job.id),
      newTracked(job, "fetch", name),
    ]);
    toast("Downloading in the background…");
  }

  // patchJob applies a job action and folds the returned state back in. Pausing
  // zeroes the shown rate; resuming restarts the rate sampling window.
  async function patchJob(
    id: number,
    act: (id: number) => Promise<Job>,
    extra: Partial<TrackedJob> = {},
  ) {
    try {
      const fresh = await act(id);
      setJobs((cur) =>
        cur.map((j) =>
          j.id === id ? { ...j, status: fresh.status, ...extra } : j,
        ),
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Could not update the download.",
      );
    }
  }
  const jobPause = (id: number) =>
    void patchJob(id, api.pauseJob, { speed: 0 });
  const jobResume = (id: number) =>
    void patchJob(id, api.resumeJob, { sampledAt: Date.now(), speed: 0 });
  const jobCancel = (id: number) => void patchJob(id, api.cancelJob);

  async function renameEntry(entry: Entry, name: string) {
    const to = joinPath(parentOf(entry.path), name);
    // The new name shows at once; the silent refresh reconciles (and fixes
    // child paths when a folder moved). A failure reloads the truth.
    setEntries((cur) =>
      cur.map((e) => (e.path === entry.path ? { ...e, path: to, name } : e)),
    );
    clearSelection();
    try {
      await api.move(entry.path, to);
    } finally {
      void load(path, { silent: true });
    }
    toast.success(`Renamed to “${name}”`);
  }

  async function deleteEntries(list: Entry[]) {
    // Deleted rows vanish at once instead of flashing through a spinner; the
    // silent refresh brings back anything the server refused to delete.
    const gone = new Set(list.map((e) => e.path));
    setEntries((cur) => cur.filter((e) => !gone.has(e.path)));
    clearSelection();
    let done = 0;
    for (const entry of list) {
      try {
        await api.remove(entry.path, entry.is_dir);
        done++;
      } catch (err) {
        toast.error(
          err instanceof ApiError
            ? err.message
            : `Could not delete “${entry.name}”`,
        );
      }
    }
    void load(path, { silent: true });
    void refreshSpace();
    if (done > 0) {
      toast.success(
        done > 1
          ? `${done} items moved to trash`
          : `“${list[0]!.name}” moved to trash`,
      );
    }
  }

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    onSignedOut();
  }, [onSignedOut]);

  function toggleSort(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
  }

  const onlyOne = selected.length === 1 ? selected[0]! : null;
  const one = onlyOne ? entryPerms(onlyOne, perms) : null;
  const everySelected = selected.every((en) => entryPerms(en, perms).delete);
  const canCreateHere = perms.write && path !== "/members";
  const canPasteRef =
    clipboard !== null &&
    clipboard.mode === "copy" &&
    clipboard.entries.length === 1 &&
    path !== "/members";

  const rowContext = useMemo<RowContext>(
    () => ({
      actions: actionsRef,
      perms,
      showLocation: inSearch,
      canPaste: clipboard !== null && path !== "/members",
      canPasteRef,
      canManageAccess: user.is_admin,
      tileSize: GRID_SIZES[gridSize]!,
      renamingPath: renaming,
      focusEntry,
      hasSelection: selected.length > 0,
    }),
    [
      perms,
      inSearch,
      clipboard,
      path,
      canPasteRef,
      user.is_admin,
      gridSize,
      renaming,
      focusEntry,
      selected.length,
    ],
  );

  const cutPaths = useMemo(
    () =>
      new Set(
        clipboard?.mode === "cut" ? clipboard.entries.map((e) => e.path) : [],
      ),
    [clipboard],
  );

  // Which menu the browse area is showing
  const [menuTarget, setMenuTarget] = useState<Entry | null | undefined>(
    undefined,
  );
  const entriesByPath = useMemo(() => {
    const map = new Map<string, Entry>();
    for (const entry of ordered) map.set(entry.path, entry);
    return map;
  }, [ordered]);

  /** Resolves the entry a context-menu event landed on, if any. */
  const onBrowseContextMenu = useCallback(
    (e: MouseEvent) => {
      const el =
        e.target instanceof Element
          ? e.target.closest("[data-entry-path]")
          : null;
      const path = el?.getAttribute("data-entry-path");
      const entry = path ? entriesByPath.get(path) : undefined;
      if (entry) {
        actionsRef.current.contextTarget(entry);
        setMenuTarget(entry);
        return;
      }
      if (canCreateHere) setMenuTarget(null);
    },
    [entriesByPath, canCreateHere],
  );

  // breadcrumb, listing and the box-selection overlay, all under one menu
  const browseArea = (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onMouseDown={box.onMouseDown}
      onClick={(e) => box.click(() => clearUnlessEntry(e, clearSelection))}
    >
      <Breadcrumb
        path={path}
        home={homePath}
        onNavigate={(p) => {
          setPath(p);
          setQuery("");
        }}
        actions={actions}
      />
      {loading && entries.length === 0 ? (
        <div className="grid h-full place-items-center">
          <CircleNotchIcon
            className="size-6 animate-spin text-muted-foreground"
            aria-label="Loading"
          />
        </div>
      ) : inSearch && searchResults === null ? (
        <div className="grid h-full place-items-center">
          <CircleNotchIcon
            className="size-6 animate-spin text-muted-foreground"
            aria-label="Loading"
          />
        </div>
      ) : ordered.length === 0 ? (
        <Empty
          title={inSearch ? "No matches" : "Nothing here"}
          detail={
            inSearch
              ? "No file matches your search."
              : "Drop files or folders anywhere on this page to upload them."
          }
        />
      ) : view === "grid" ? (
        <GridView
          groups={groups}
          ctx={rowContext}
          selection={selection}
          sharedPaths={sharedPaths}
          cutPaths={cutPaths}
          dropTarget={dropTarget}
          counts={counts}
          focusPath={focusPath}
          focusSeq={focusSeq}
        />
      ) : (
        <ListView
          rows={listRows}
          sort={sort}
          onSort={toggleSort}
          ctx={rowContext}
          selection={selection}
          sharedPaths={sharedPaths}
          cutPaths={cutPaths}
          dropTarget={dropTarget}
          counts={counts}
          focusPath={focusPath}
          focusSeq={focusSeq}
        />
      )}
      <BoxOverlay overlayRef={boxRect} />
    </div>
  );

  return (
    <div className="flex h-dvh bg-background">
      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          aria-hidden
          onClick={() => setNavOpen(false)}
        />
      )}
      <Sidebar
        user={user}
        space={space}
        section={screen}
        create={createActions}
        canCreate={canCreateHere}
        mobileOpen={navOpen}
        onNavigate={() => setNavOpen(false)}
        onHome={goHome}
        onTrash={goTrash}
        onShared={goShared}
        onSharedWithMe={goSharedWithMe}
        onMembers={goMembers}
        onActivity={goActivity}
        onSettings={goSettings}
        onSignOut={signOut}
        version={version}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-card/40 px-2 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open navigation"
            onClick={() => setNavOpen(true)}
          >
            <ListIcon />
          </Button>
          <span className="font-display text-lg font-semibold tracking-tight">
            ByteWing
          </span>
        </header>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {screen === "trash" ? (
        <TrashScreen onChanged={refreshSpace} />
      ) : screen === "shared" ? (
        <SharesScreen
          me={user}
          mode="links"
          onOpen={(p) => {
            setScreen("files");
            setPath(p);
            setQuery("");
          }}
        />
      ) : screen === "shared-with-me" ? (
        <SharesScreen
          me={user}
          mode="incoming"
          onOpen={(p) => {
            setScreen("files");
            setPath(p);
            setQuery("");
          }}
        />
      ) : screen === "members" ? (
        <MembersScreen me={user} />
      ) : screen === "settings" ? (
        <SettingsScreen
          me={user}
          minPasswordLength={minPasswordLength}
          onSignedOut={onSignedOut}
        />
      ) : screen === "activity" ? (
        <ActivityScreen />
      ) : (
        <div
          className="relative flex min-w-0 flex-1 flex-col"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(MOVE_MIME)) return;
            if (path === "/members") return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            // A move dropped on empty space (no folder under it) is simply
            // cancelled — it is never an upload.
            if (e.dataTransfer.types.includes(MOVE_MIME)) {
              setDragging(false);
              return;
            }
            e.preventDefault();
            setDragging(false);
            if (path === "/members") return;
            // Capture entries synchronously: a DataTransfer is only valid during
            // the drop. Folders come through the entries API (no native prompt);
            // a browser that exposes none falls back to the flat file list.
            const entries = dropEntries(e.dataTransfer);
            if (entries.length) void dropUpload(entries);
            else if (e.dataTransfer.files.length)
              void upload(e.dataTransfer.files);
          }}
        >
          {selected.length > 0 ? (
            <header className="flex h-14 shrink-0 flex-nowrap items-center gap-1.5 overflow-hidden border-b bg-accent/40 px-2 md:gap-2 md:px-4">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Clear selection"
                onClick={clearSelection}
              >
                <XIcon />
              </Button>
              <span className="min-w-0 truncate text-sm font-medium whitespace-nowrap">
                {selected.length} selected
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {perms.read && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="sel-action"
                    aria-label="Download"
                    title="Download"
                    onClick={() => {
                      // A lone file downloads directly; anything else — several
                      // items, or a folder — is streamed as a zip.
                      if (onlyOne && !onlyOne.is_dir) download(onlyOne);
                      else void downloadZip(selected);
                    }}
                  >
                    <DownloadIcon />
                    <span className="sel-action-label">Download</span>
                  </Button>
                )}
                {onlyOne && one && one.write && one.delete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="sel-action"
                    aria-label="Rename"
                    title="Rename"
                    onClick={() => actions.rename(onlyOne)}
                  >
                    <PencilSimpleIcon />
                    <span className="sel-action-label">Rename</span>
                  </Button>
                )}
                {perms.read && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="sel-action"
                    aria-label="Copy"
                    title="Copy"
                    onClick={() => {
                      setClipboard({ mode: "copy", entries: selected });
                      clearSelection();
                    }}
                  >
                    <CopyIcon />
                    <span className="sel-action-label">Copy</span>
                  </Button>
                )}
                {everySelected && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="sel-action"
                    aria-label="Move"
                    title="Move"
                    onClick={() => {
                      setClipboard({ mode: "cut", entries: selected });
                      clearSelection();
                    }}
                  >
                    <ScissorsIcon />
                    <span className="sel-action-label">Move</span>
                  </Button>
                )}
                {everySelected && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="sel-action text-destructive hover:text-destructive"
                    aria-label="Delete"
                    title="Delete"
                    onClick={() =>
                      setDialog({ kind: "delete", entries: selected })
                    }
                  >
                    <TrashIcon />
                    <span className="sel-action-label">Delete</span>
                  </Button>
                )}
              </div>
            </header>
          ) : (
            <header className="flex h-14 shrink-0 flex-nowrap items-center gap-2 border-b px-4 md:gap-3">
              <div className="relative min-w-0 max-w-md flex-1">
                {searching ? (
                  <CircleNotchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                ) : (
                  <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                )}
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.currentTarget.value)}
                  placeholder={
                    path === "/"
                      ? "Search all files…"
                      : "Search from this folder…"
                  }
                  className="files-search pl-9 pr-11 md:pr-9"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground md:right-2 md:size-6"
                  >
                    <XIcon className="size-4" />
                  </button>
                )}
              </div>

              <div className="ml-auto flex flex-wrap items-center gap-2 md:flex-nowrap">
                {clipboard && canCreateHere && (
                  <button
                    type="button"
                    onClick={() => void doPaste()}
                    title={`Paste ${clipboard.entries.length} item${clipboard.entries.length > 1 ? "s" : ""} here`}
                    className="flex min-h-11 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-sm text-primary hover:bg-primary/15 md:min-h-0"
                  >
                    <ClipboardTextIcon className="size-4" />
                    Paste ({clipboard.entries.length})
                  </button>
                )}
                {clipboard && canCreateHere && canPasteRef && (
                  <button
                    type="button"
                    onClick={() => void doPasteRef()}
                    title="Paste a link to the copied item — a pointer back to the original, not a copy of it"
                    className="flex min-h-11 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-sm text-primary hover:bg-primary/15 md:min-h-0"
                  >
                    <LinkIcon className="size-4" />
                    Paste link
                  </button>
                )}
                <Button
                  variant="outline"
                  size="icon"
                  className="files-control files-icon-control size-8"
                  aria-label="Refresh listing"
                  title="Refresh"
                  disabled={refreshing}
                  onClick={() => {
                    setRefreshing(true);
                    void Promise.all([
                      load(path, { silent: true }),
                      refreshSpace(),
                    ]).finally(() => setRefreshing(false));
                  }}
                >
                  <ArrowsClockwiseIcon
                    className={refreshing ? "animate-spin" : undefined}
                  />
                </Button>
                <ViewToggle view={view} onChange={setView} />
                <DisplayOptions
                  sort={sort}
                  onSortKey={(key) => setSort((c) => ({ key, dir: c.dir }))}
                  onSortDir={(dir) => setSort((c) => ({ key: c.key, dir }))}
                  group={group}
                  onGroup={setGroup}
                  gridSize={gridSize}
                  onGridSize={setGridSize}
                  showSize={view === "grid"}
                />
              </div>
            </header>
          )}

          {error && (
            <p
              role="alert"
              className="border-b bg-destructive/10 px-4 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          )}

          {inSearch && searchTruncated && ordered.length > 0 && (
            <p className="border-b bg-amber-500/10 px-4 py-1.5 text-xs text-muted-foreground">
              Showing the first {ordered.length} matches — refine your search to
              narrow it down.
            </p>
          )}

          <ContextMenu
            open={menuTarget !== undefined}
            onOpenChange={(open) => {
              if (!open) setMenuTarget(undefined);
            }}
          >
            <ContextMenuTrigger
              asChild
              onContextMenu={(e) => {
                // On touch a long press selects rows; it must not open a menu.
                // Only the "…" button opens the entry menu, and it flags its
                // synthetic contextmenu event.
                if (isCoarsePointer() && !openingFromButton) {
                  e.preventDefault();
                  return;
                }
                onBrowseContextMenu(e);
              }}
            >
              {browseArea}
            </ContextMenuTrigger>
            {menuTarget ? (
              <EntryMenuContent entry={menuTarget} ctx={rowContext} />
            ) : menuTarget === null ? (
              <ContextMenuContent className="w-52">
                <CreateContextItems actions={createActions} />
                {clipboard && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => void doPaste()}>
                      <ClipboardTextIcon />
                      Paste ({clipboard.entries.length})
                      <ContextMenuShortcut>⌘V</ContextMenuShortcut>
                    </ContextMenuItem>
                    {canPasteRef && (
                      <ContextMenuItem onSelect={() => void doPasteRef()}>
                        <LinkIcon />
                        Paste link
                        <ContextMenuShortcut>⌘⇧V</ContextMenuShortcut>
                      </ContextMenuItem>
                    )}
                  </>
                )}
              </ContextMenuContent>
            ) : null}
          </ContextMenu>

          {dragging && path !== "/members" && (
            <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-primary/10 backdrop-blur-sm">
              <div className="rounded-xl border-2 border-dashed border-primary bg-card px-8 py-6 text-lg font-medium text-primary">
                Drop to upload
              </div>
            </div>
          )}

          <div className="fixed bottom-4 right-4 z-20 flex flex-col items-end gap-3">
            <Transfers
              onClear={clearTransfers}
              onCancel={cancelTransfers}
              onCancelTransfer={cancelTransfer}
            />
            <JobsPanel
              jobs={jobs}
              onClear={() => setJobs([])}
              onPause={jobPause}
              onResume={jobResume}
              onCancel={jobCancel}
            />
          </div>
        </div>
      )}
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.currentTarget.files?.length) void upload(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />

      <input
        ref={dirInput}
        type="file"
        hidden
        // webkitdirectory turns the picker into a folder picker; it is not in the
        // React types, so it is spread in as an attribute.
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        onChange={(e) => {
          if (e.currentTarget.files?.length)
            void importFolder(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />

      {dialog?.kind === "new-folder" && (
        <NameDialog
          title="New folder"
          label="Folder name"
          submitLabel="Create"
          onSubmit={createFolder}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "fetch-url" && (
        <NameDialog
          title="Download from URL"
          label="File URL"
          submitLabel="Download"
          paste
          onSubmit={fetchFromUrl}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          entries={dialog.entries}
          onConfirm={() => deleteEntries(dialog.entries)}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === "share" && (
        <ShareDialog
          entry={dialog.entry}
          onCreated={refreshShares}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.kind === "access" && (
        <AccessDialog entry={dialog.entry} onClose={() => setDialog(null)} />
      )}

      {dialog?.kind === "info" && (
        <FileInfoDialog entry={dialog.entry} onClose={() => setDialog(null)} />
      )}

      {preview && (
        <PreviewOverlay
          objectStorage={objectStorage}
          entry={preview}
          siblings={previewSiblings}
          inlinePreview={inlinePreview}
          onNavigate={setPreview}
          onClose={() => setPreview(null)}
          onDownload={download}
        />
      )}
    </div>
  );
}

function comparatorFor(sort: { key: SortKey; dir: SortDir }) {
  const sign = sort.dir === "asc" ? 1 : -1;
  return (a: Entry, b: Entry) => {
    let r = 0;
    if (sort.key === "name")
      r = a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    else if (sort.key === "size") r = a.size - b.size;
    else r = new Date(a.mod_time).getTime() - new Date(b.mod_time).getTime();
    return r * sign;
  };
}

function sortEntries(
  list: Entry[],
  sort: { key: SortKey; dir: SortDir },
): Entry[] {
  const cmp = comparatorFor(sort);
  const folders = list.filter((e) => e.is_dir).sort(cmp);
  const files = list.filter((e) => !e.is_dir).sort(cmp);
  return [...folders, ...files];
}

function dateBucket(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "Older";
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const day = 86_400_000;
  if (t >= startOfToday) return "Today";
  if (t >= startOfToday - day) return "Yesterday";
  if (t >= startOfToday - 7 * day) return "Earlier this week";
  if (t >= startOfToday - 30 * day) return "Earlier this month";
  return "Older";
}

function buildGroups(
  list: Entry[],
  group: GroupBy,
  sort: { key: SortKey; dir: SortDir },
): Group[] {
  if (group === "none") {
    return [{ key: "all", label: "", entries: sortEntries(list, sort) }];
  }
  const cmp = comparatorFor(sort);
  const buckets = new Map<string, Entry[]>();
  for (const entry of list) {
    const label =
      group === "type" ? categoryLabel(entry) : dateBucket(entry.mod_time);
    const arr = buckets.get(label);
    if (arr) arr.push(entry);
    else buckets.set(label, [entry]);
  }
  const order = group === "type" ? TYPE_ORDER : DATE_ORDER;
  const result: Group[] = [];
  for (const label of order) {
    const arr = buckets.get(label);
    if (arr) {
      result.push({ key: label, label, entries: arr.sort(cmp) });
      buckets.delete(label);
    }
  }
  // Anything not in the known order (shouldn't happen) trails, still sorted.
  for (const [label, arr] of buckets)
    result.push({ key: label, label, entries: arr.sort(cmp) });
  return result;
}

function flattenGroups(groups: Group[]): ListItem[] {
  const rows: ListItem[] = [];
  for (const g of groups) {
    if (g.label)
      rows.push({
        type: "header",
        id: `h:${g.key}`,
        label: g.label,
        count: g.entries.length,
      });
    for (const entry of g.entries) rows.push({ type: "entry", entry });
  }
  return rows;
}

/** freeName returns name, or name with a "(copy)" suffix, whichever the folder
 *  does not already hold — so a paste never silently overwrites. */
function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; ; i++) {
    const candidate =
      i === 1 ? `${base} (copy)${ext}` : `${base} (copy ${i})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** intentOf reads the modifier keys the same way everywhere. */
function intentOf(e: MouseEvent): ClickIntent {
  if (e.metaKey || e.ctrlKey) return "toggle";
  if (e.shiftKey) return "range";
  return "replace";
}

/** clearUnlessEntry clears the selection for clicks on empty browse-area space. */
function clearUnlessEntry(e: MouseEvent, onClearSelection: () => void) {
  const el = e.target instanceof Element ? e.target : null;
  if (el?.closest(INTERACTIVE_SELECTOR)) return;
  onClearSelection();
}

function BoxOverlay({
  overlayRef,
}: {
  overlayRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      ref={overlayRef}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-20 rounded-lg border border-primary bg-primary/15 opacity-0"
      style={{ transition: `opacity ${FADE_MS}ms` }}
    />
  );
}

/**
 * moveDragProps builds the drag-and-drop handlers a row or tile needs to move
 * files in-app: any entry can be picked up, and a folder accepts a drop. The
 * MOVE_MIME payload marks the drag as an internal move so it never triggers the
 * upload overlay. `variant` picks the multi-item preview's shape: a grid tile,
 * or the list row's horizontal bar.
 *
 * The handlers read the latest actions through ctx when they fire.
 */
function moveDragProps(
  entry: Entry,
  ctx: RowContext,
  canDelete: boolean,
  renaming: boolean,
  variant: "tile" | "row" = "tile",
) {
  return {
    draggable: canDelete && !renaming,
    onDragStart: (e: DragEvent) => {
      if (!canDelete) return;
      const actions = ctx.actions.current;
      const paths = actions.dragPaths(entry);
      e.dataTransfer.setData(MOVE_MIME, JSON.stringify(paths));
      e.dataTransfer.effectAllowed = "move";
      installDragGhost(e.dataTransfer, paths.length, ctx.tileSize, variant);
    },
    onDragEnd: () => {
      clearDragGhost();
      ctx.actions.current.setDropTarget(null);
    },
    onDragOver: (e: DragEvent) => {
      if (!entry.is_dir || !e.dataTransfer.types.includes(MOVE_MIME)) return;
      if (entry.path === "/members") return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (ctx.actions.current.dropTarget !== entry.path)
        ctx.actions.current.setDropTarget(entry.path);
    },
    onDragLeave: () => {
      if (entry.is_dir && ctx.actions.current.dropTarget === entry.path)
        ctx.actions.current.setDropTarget(null);
    },
    onDrop: (e: DragEvent) => {
      if (!entry.is_dir) return;
      const raw = e.dataTransfer.getData(MOVE_MIME);
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      const actions = ctx.actions.current;
      actions.setDropTarget(null);
      try {
        actions.moveInto(entry.path, entry.name, JSON.parse(raw) as string[]);
      } catch {
        // A malformed payload is not something to act on.
      }
    },
  };
}

function ViewToggle({
  view,
  onChange,
}: {
  view: View;
  onChange: (v: View) => void;
}) {
  const options: { value: View; label: string; icon: ReactNode }[] = [
    { value: "list", label: "List", icon: <ListIcon /> },
    { value: "grid", label: "Icons", icon: <SquaresFourIcon /> },
  ];
  return (
    <div className="files-view-toggle flex items-center gap-1 rounded-md border p-0.5">
      {options.map((o) => (
        <Button
          key={o.value}
          variant={view === o.value ? "secondary" : "ghost"}
          size="icon"
          className="files-control size-7"
          aria-label={`${o.label} view`}
          aria-pressed={view === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
        </Button>
      ))}
    </div>
  );
}

function DisplayOptions({
  sort,
  onSortKey,
  onSortDir,
  group,
  onGroup,
  gridSize,
  onGridSize,
  showSize,
}: {
  sort: { key: SortKey; dir: SortDir };
  onSortKey: (key: SortKey) => void;
  onSortDir: (dir: SortDir) => void;
  group: GroupBy;
  onGroup: (g: GroupBy) => void;
  gridSize: number;
  onGridSize: (n: number) => void;
  showSize: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="files-control files-options-control gap-2">
          <SlidersHorizontalIcon />
          <span className="hidden sm:inline">Options</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={sort.key}
          onValueChange={(v) => onSortKey(v as SortKey)}
        >
          <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="size">Size</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="modified">
            Last modified
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={sort.dir}
          onValueChange={(v) => onSortDir(v as SortDir)}
        >
          <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={group}
          onValueChange={(v) => onGroup(v as GroupBy)}
        >
          <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="type">Type</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="date">
            Date modified
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {showSize && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Icon size</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={String(gridSize)}
              onValueChange={(v) => onGridSize(Number(v))}
            >
              {GRID_SIZES.map((s, i) => (
                <DropdownMenuRadioItem key={s.label} value={String(i)}>
                  {s.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Breadcrumb({
  path,
  home,
  onNavigate,
  actions,
}: {
  path: string;
  home: string;
  onNavigate: (p: string) => void;
  actions: EntryActions;
}) {
  const inHome = path === home || (home !== "/" && path.startsWith(home + "/"));
  const relative = inHome ? path.slice(home.length) : path;
  const segments =
    relative === "" || relative === "/"
      ? []
      : relative.replace(/^\//, "").split("/");
  const targetFor = (index: number) =>
    inHome
      ? home + "/" + segments.slice(0, index + 1).join("/")
      : "/" + segments.slice(0, index + 1).join("/");
  const upTarget = parentOf(path);
  const showUp = path !== home && !(upTarget === "/" && home !== "/");
  const dropFor = (target: string, name: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(MOVE_MIME)) return;
      if (target === "/members") return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (actions.dropTarget !== target) actions.setDropTarget(target);
    },
    onDragLeave: () => {
      if (actions.dropTarget === target) actions.setDropTarget(null);
    },
    onDrop: (e: DragEvent) => {
      const raw = e.dataTransfer.getData(MOVE_MIME);
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      actions.setDropTarget(null);
      try {
        actions.moveInto(target, name, JSON.parse(raw) as string[]);
      } catch {
        // A malformed payload is not something to act on.
      }
    },
  });
  const highlight = (target: string) =>
    actions.dropTarget === target ? "bg-primary/15 ring-2 ring-primary" : "";
  return (
    <nav
      aria-label="Location"
      className="my-1.5 ml-3 mr-auto inline-flex items-center gap-0.5 max-md:max-w-[calc(100%-1.5rem)] max-md:flex-wrap"
      onContextMenu={(e) => {
        // exempt from the browse area's context menu
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        className={`gap-1.5 ${highlight(home)}`}
        onClick={() => onNavigate(home)}
        {...(path === home ? {} : dropFor(home, "Home"))}
      >
        <HouseIcon className="size-4" aria-hidden />
        Home
      </Button>
      {segments.map((segment, index) => {
        const target = targetFor(index);
        return (
          <div key={target} className="flex items-center gap-0.5">
            <CaretRightIcon
              className="size-4 text-muted-foreground"
              aria-hidden
              data-control
            />
            <Button
              variant="ghost"
              size="sm"
              className={highlight(target)}
              onClick={() => onNavigate(target)}
              {...(target === path ? {} : dropFor(target, segment))}
            >
              {displayName({ name: segment, path: target })}
            </Button>
          </div>
        );
      })}
      {showUp && (
        <Button
          variant="ghost"
          size="icon"
          className="ml-1 size-8"
          aria-label="Up one level"
          onClick={() => onNavigate(upTarget)}
        >
          <CaretUpIcon />
        </Button>
      )}
    </nav>
  );
}

/** EntryMenuContent lists the actions available on one entry. */
function EntryMenuContent({
  entry,
  ctx,
}: {
  entry: Entry;
  ctx: RowContext;
}) {
  const p = entryPerms(entry, ctx.perms);
  const share = p.share;
  const manage = ctx.canManageAccess;
  const copy = p.read;
  const cut = p.delete;
  const paste = ctx.canPaste && p.write;
  const rename = p.write && p.delete;
  const remove = p.delete;
  const following = useRef(false);
  return (
    <ContextMenuContent
      className="w-48"
      onCloseAutoFocus={(e) => {
        const follow = following.current;
        following.current = false;
        e.preventDefault();
        if (follow) ctx.actions.current.completeReveal();
        else
          document
            .querySelector<HTMLElement>(
              `[data-entry-path="${CSS.escape(entry.path)}"]`,
            )
            ?.focus({ preventScroll: true });
      }}
    >
      {entry.is_dir ? (
        <ContextMenuItem onSelect={() => ctx.actions.current.open(entry)}>
          <FolderOpenIcon />
          Open
        </ContextMenuItem>
      ) : (
        <>
          <ContextMenuItem onSelect={() => ctx.actions.current.open(entry)}>
            <EyeIcon />
            Open
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => ctx.actions.current.download(entry)}
          >
            <DownloadSimpleIcon />
            Download
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => ctx.actions.current.checksum(entry)}
          >
            <FingerprintIcon />
            Copy SHA-256
          </ContextMenuItem>
          {entry.name.toLowerCase().endsWith(".zip") && p.write && (
            <ContextMenuItem
              onSelect={() => ctx.actions.current.extract(entry)}
            >
              <FileZipIcon />
              Extract here
            </ContextMenuItem>
          )}
        </>
      )}
      {entry.ref && (
        <ContextMenuItem
          onSelect={() => {
            following.current = true;
            ctx.actions.current.goToOriginal(entry);
          }}
        >
          <LinkIcon />
          Go to original
        </ContextMenuItem>
      )}
      {entry.is_dir && p.read && (
        <ContextMenuItem
          onSelect={() => ctx.actions.current.downloadZip(entry)}
        >
          <DownloadSimpleIcon />
          Download (.zip)
        </ContextMenuItem>
      )}

      {(share || manage) && <ContextMenuSeparator />}
      {share && (
        <ContextMenuItem onSelect={() => ctx.actions.current.share(entry)}>
          <ShareNetworkIcon />
          Share…
        </ContextMenuItem>
      )}
      {manage && (
        <ContextMenuItem
          onSelect={() => ctx.actions.current.manageAccess(entry)}
        >
          <KeyIcon />
          Manage access…
        </ContextMenuItem>
      )}

      {(copy || cut || paste) && <ContextMenuSeparator />}
      {copy && (
        <ContextMenuItem onSelect={() => ctx.actions.current.copy(entry)}>
          <CopyIcon />
          Copy
          <ContextMenuShortcut>⌘C</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {cut && (
        <ContextMenuItem onSelect={() => ctx.actions.current.cut(entry)}>
          <ScissorsIcon />
          Cut
          <ContextMenuShortcut>⌘X</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {paste && (
        <ContextMenuItem onSelect={() => ctx.actions.current.paste()}>
          <ClipboardTextIcon />
          Paste
          <ContextMenuShortcut>⌘V</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {paste && ctx.canPasteRef && (
        <ContextMenuItem onSelect={() => ctx.actions.current.pasteRef()}>
          <LinkIcon />
          Paste link
          <ContextMenuShortcut>⌘⇧V</ContextMenuShortcut>
        </ContextMenuItem>
      )}

      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger className="gap-2 [&_svg:not([class*='size-'])]:size-4">
          <PaletteIcon />
          Color
          {entry.color && (
            <span className="grid size-4 shrink-0 place-items-center">
              <span
                className="size-2.5 rounded-full ring-1 ring-border"
                style={{ background: colorHex(entry.color) }}
                aria-hidden
              />
            </span>
          )}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-44">
          {Object.entries(COLORS).map(([id, c]) => (
            <ContextMenuItem
              key={id}
              role="menuitemradio"
              aria-checked={entry.color === id}
              onSelect={() => ctx.actions.current.setColor(entry, id)}
            >
              <span className="grid size-4 shrink-0 place-items-center">
                <span
                  className="size-2.5 rounded-full ring-1 ring-border"
                  style={{ background: c.hex }}
                  aria-hidden
                />
              </span>
              {c.label}
              {entry.color === id && <CheckIcon className="ml-auto" />}
            </ContextMenuItem>
          ))}
          <ContextMenuItem
            role="menuitemradio"
            aria-checked={!entry.color}
            onSelect={() => ctx.actions.current.setColor(entry, null)}
          >
            <ProhibitIcon />
            No colour
            {!entry.color && <CheckIcon className="ml-auto" />}
          </ContextMenuItem>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => ctx.actions.current.info(entry)}>
        <InfoIcon />
        {entry.is_dir ? "Folder info" : "File info"}
      </ContextMenuItem>
      {rename && (
        <ContextMenuItem onSelect={() => ctx.actions.current.rename(entry)}>
          <PencilSimpleIcon />
          Rename
          <ContextMenuShortcut>F2</ContextMenuShortcut>
        </ContextMenuItem>
      )}
      {remove && (
        <ContextMenuItem
          variant="destructive"
          onSelect={() => ctx.actions.current.remove(entry)}
        >
          <TrashIcon />
          Move to Trash
          <ContextMenuShortcut>Del</ContextMenuShortcut>
        </ContextMenuItem>
      )}
    </ContextMenuContent>
  );
}

type ListProps = {
  rows: ListItem[];
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
  ctx: RowContext;
  selection: Set<string>;
  sharedPaths: Set<string>;
  cutPaths: Set<string>;
  dropTarget: string | null;
  counts: Record<string, ChildCount | null>;
  focusPath: string | null;
  focusSeq: number;
};

// One grid template shared by the column header and every row so they line up.
// On narrow screens only the icon, name and actions are shown.
const listGrid =
  "grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-3 md:grid-cols-[1.5rem_1fr_6rem_9rem_5rem]";

function isCoarsePointer() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(hover: none) and (pointer: coarse)").matches
  );
}

let openingFromButton = false;

function openContextMenuAt(button: HTMLElement) {
  const row = button.closest<HTMLElement>("[data-entry-path]");
  if (!row) return;
  const r = button.getBoundingClientRect();
  openingFromButton = true;
  try {
    row.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
      }),
    );
  } finally {
    openingFromButton = false;
  }
}

const LONG_PRESS_MS = 500;

function useTouchSelect(entry: Entry, ctx: RowContext, selecting: boolean) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    start.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isCoarsePointer() || e.pointerType !== "touch" || e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('[data-slot="button"], input, textarea, select, a')) return;
    fired.current = false;
    start.current = { x: e.clientX, y: e.clientY };
    timer.current = window.setTimeout(() => {
      timer.current = null;
      start.current = null;
      fired.current = true;
      ctx.actions.current.select(entry, "toggle");
    }, LONG_PRESS_MS);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    if (dx * dx + dy * dy > 100) cancel();
  };
  const onPointerUp = () => cancel();
  const onPointerCancel = () => cancel();
  const onClick = (e: MouseEvent) => {
    if (!isCoarsePointer()) {
      ctx.actions.current.select(entry, intentOf(e));
      return;
    }
    if (fired.current) {
      fired.current = false;
      return;
    }
    if (selecting) ctx.actions.current.select(entry, "toggle");
    else ctx.actions.current.open(entry);
  };
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClick };
}

const CUT_CLASSES =
  "opacity-60 outline-dashed outline-1 -outline-offset-1 outline-muted-foreground/70";

/** locationLabel names the folder an entry lives in, for search results. */
function locationLabel(path: string): string {
  const parent = parentOf(path);
  return parent === "/" ? "Home" : parent.slice(1);
}

function ListView({
  rows,
  sort,
  onSort,
  ctx,
  selection,
  sharedPaths,
  cutPaths,
  dropTarget,
  counts,
  focusPath,
  focusSeq,
}: ListProps) {
  const viewport = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => viewport.current,
    estimateSize: (i) =>
      rows[i]?.type === "header" ? headerHeight : rowHeight,
    getItemKey: (i) => {
      const row = rows[i];
      return row ? (row.type === "header" ? row.id : row.entry.path) : i;
    },
    overscan: 8,
  });

  useEffect(() => {
    if (!focusPath) return;
    if (ctx.renamingPath) return;
    const idx = rows.findIndex(
      (r) => r.type === "entry" && r.entry.path === focusPath,
    );
    if (idx < 0) return;
    virtualizer.scrollToIndex(idx);
    let id = 0;
    const attempt = (triesLeft: number) => {
      const el = viewport.current?.querySelector<HTMLElement>(
        `[data-entry-path="${CSS.escape(focusPath)}"]`,
      );
      if (el) {
        el.focus({ preventScroll: true });
        return;
      }
      if (triesLeft > 0)
        id = requestAnimationFrame(() => attempt(triesLeft - 1));
    };
    id = requestAnimationFrame(() => attempt(10));
    return () => cancelAnimationFrame(id);
  }, [
    focusPath,
    focusSeq,
    rows,
    virtualizer,
    ctx.renamingPath,
    ctx.focusEntry,
  ]);

  const move = (step: -1 | 1) => {
    if (!focusPath) return;
    const entryRows = rows.filter(
      (r): r is Extract<ListItem, { type: "entry" }> => r.type === "entry",
    );
    const i = entryRows.findIndex((r) => r.entry.path === focusPath);
    const next = entryRows[i + step];
    if (!next) return;
    ctx.focusEntry(next.entry.path);
  };

  return (
    <div
      ref={viewport}
      className="min-h-0 flex-1 overflow-auto"
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        move(e.key === "ArrowDown" ? 1 : -1);
      }}
    >
      <div
        className={`${listGrid} sticky top-0 z-10 border-b bg-background px-4 py-1 text-xs font-medium text-muted-foreground md:py-2`}
      >
        <span />
        <SortHeader
          label="Name"
          active={sort.key === "name"}
          dir={sort.dir}
          onClick={() => onSort("name")}
        />
        <span className="hidden md:block">
          <SortHeader
            label="Size"
            active={sort.key === "size"}
            dir={sort.dir}
            onClick={() => onSort("size")}
            align="right"
          />
        </span>
        <span className="hidden md:block">
          <SortHeader
            label="Last modified"
            active={sort.key === "modified"}
            dir={sort.dir}
            onClick={() => onSort("modified")}
            align="right"
          />
        </span>
        <span className="hidden md:block" />
      </div>

      <div
        className="relative w-full"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          if (!row) return null;
          return (
            <div
              key={item.key}
              className="absolute inset-x-0 top-0"
              style={{
                height: `${item.size}px`,
                transform: `translateY(${item.start}px)`,
              }}
            >
              {row.type === "header" ? (
                <div className="flex h-full items-center gap-2 bg-muted/40 px-4 text-xs font-medium text-muted-foreground">
                  {row.label}
                  <span className="text-muted-foreground/60">{row.count}</span>
                </div>
              ) : (
                <ListRow
                  entry={row.entry}
                  ctx={ctx}
                  selected={selection.has(row.entry.path)}
                  shared={sharedPaths.has(row.entry.path)}
                  cut={cutPaths.has(row.entry.path)}
                  isTarget={row.entry.is_dir && dropTarget === row.entry.path}
                  focused={focusPath === row.entry.path}
                  childCount={counts[row.entry.path]}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SortHeader({
  label,
  active,
  dir,
  align,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align?: "right";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-11 items-center gap-1 outline-none hover:text-foreground focus-visible:text-foreground md:min-h-0 ${
        align === "right" ? "justify-end" : ""
      } ${active ? "text-foreground" : ""}`}
    >
      {label}
      {active &&
        (dir === "asc" ? (
          <ArrowUpIcon className="size-3" />
        ) : (
          <ArrowDownIcon className="size-3" />
        ))}
    </button>
  );
}

/** RenameField swaps an entry's name for a live input: Enter applies, Escape
 *  — or a click anywhere outside it, which blurs it — cancels. Keys stop at
 *  the input so the row behind never reads Enter as "open" or Space as
 *  "toggle", and the initial value is selected so typing replaces the name. */
function RenameField({
  entry,
  ctx,
  className,
}: {
  entry: Entry;
  ctx: RowContext;
  className: string;
}) {
  const [value, setValue] = useState(entry.name);
  return (
    <input
      autoFocus
      value={value}
      aria-label={`Rename ${entry.name}`}
      className={`select-text ${className}`}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onFocus={(e) => {
        // The rows refocus themselves whenever focus bubbles up to them
        // (focusSeq), which would yank focus from this input, blur it, and
        // cancel the rename the moment it starts. Keep focus here.
        e.stopPropagation();
        e.currentTarget.select();
      }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => ctx.actions.current.cancelRename()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          ctx.actions.current.commitRename(entry, value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          ctx.actions.current.cancelRename();
        }
      }}
    />
  );
}

const ListRow = memo(function ListRow({
  entry,
  ctx,
  selected,
  shared,
  cut,
  isTarget,
  focused,
  childCount,
}: {
  entry: Entry;
  ctx: RowContext;
  selected: boolean;
  shared: boolean;
  cut: boolean;
  isTarget: boolean;
  focused: boolean;
  childCount: ChildCount | null | undefined;
}) {
  const { icon: Icon, color } = entryKind(entry);
  const tint = panelClasses(entry.color);
  const swatch = colorHex(entry.color);
  const linked = entry.ref != null;
  const renaming = ctx.renamingPath === entry.path;
  const p = entryPerms(entry, ctx.perms);
  const drag = moveDragProps(entry, ctx, p.delete, renaming, "row");
  const touch = useTouchSelect(entry, ctx, ctx.hasSelection);
  return (
    <div
      role="button"
      tabIndex={focused ? 0 : -1}
      aria-selected={selected}
      data-entry-path={entry.path}
      className={`group ${listGrid} h-12 cursor-default border-b border-border/60 px-4 select-none focus:ring-2 focus:ring-inset focus:ring-primary ${
        cut ? CUT_CLASSES : "outline-none"
      } ${
        isTarget
          ? "bg-primary/15 ring-2 ring-inset ring-primary"
          : selected
            ? "bg-primary/10"
            : "hover:bg-accent/60"
      }`}
      {...drag}
      {...touch}
      onFocus={() => ctx.focusEntry(entry.path)}
      onDoubleClick={() => {
        if (!isCoarsePointer()) ctx.actions.current.open(entry);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") ctx.actions.current.open(entry);
        else if (e.key === " ") {
          e.preventDefault();
          ctx.actions.current.select(entry, "toggle");
        }
      }}
    >
      {canThumb(entry) ? (
        <Thumbnail
          entry={entry}
          size={64}
          className={`grid size-6 place-items-center overflow-hidden rounded ${
            tint ?? "bg-muted"
          }`}
        >
          <Icon className={tint ? "size-5" : `size-5 ${color}`} />
        </Thumbnail>
      ) : (
        <Icon className={`size-5 ${color}`} />
      )}

      <span className="flex min-w-0 flex-col justify-center">
        <span className="flex min-w-0 items-center gap-1.5">
          {selected && (
            <CheckIcon
              weight="bold"
              aria-hidden
              className="coarse-only size-4 shrink-0 text-primary"
            />
          )}
          {swatch && (
            <span
              className="size-2 shrink-0 rounded-full ring-1 ring-border"
              style={{ background: swatch }}
              title={colorLabel(entry.color)}
              aria-label={colorLabel(entry.color)}
            />
          )}
          {renaming ? (
            <RenameField
              entry={entry}
              ctx={ctx}
              className="h-7 min-w-0 flex-1 rounded border border-primary bg-background px-2 text-sm outline-none"
            />
          ) : (
            <span className="truncate text-sm" title={displayName(entry)}>
              {displayName(entry)}
            </span>
          )}
          {shared && (
            <ShareIcon
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label="Shared"
            />
          )}
          {linked && (
            <LinkIcon
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label="Reference"
            />
          )}
        </span>
        {ctx.showLocation && (
          <span
            className="truncate text-xs text-muted-foreground"
            title={locationLabel(entry.path)}
          >
            {locationLabel(entry.path)}
          </span>
        )}
      </span>

      <span className="hidden text-right text-xs tabular-nums text-muted-foreground md:block">
        {entry.is_dir
          ? childLabel(childCount) || "—"
          : formatSize(entry.size)}
      </span>

      <span className="hidden text-right text-xs text-muted-foreground md:block">
        {formatRelativeTime(entry.mod_time) || "—"}
      </span>

      <div className="hover-reveal flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 md:gap-0">
        {!entry.is_dir && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={`Download ${entry.name}`}
            onClick={(e) => {
              e.stopPropagation();
              ctx.actions.current.download(entry);
            }}
          >
            <DownloadSimpleIcon />
          </Button>
        )}
        {p.delete && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-destructive"
            aria-label={`Trash ${entry.name}`}
            onClick={(e) => {
              e.stopPropagation();
              ctx.actions.current.remove(entry);
            }}
          >
            <TrashIcon />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="coarse-only size-9 shrink-0 text-muted-foreground"
          aria-label={`Actions for ${entry.name}`}
          onClick={(e) => {
            e.stopPropagation();
            openContextMenuAt(e.currentTarget);
          }}
        >
          <DotsThreeIcon weight="bold" />
        </Button>
      </div>
    </div>
  );
});

/**
 * GridView is a tile layout for browsing by eye. It is not virtualised: it
 * renders group sections directly, acceptable for ordinary folders.
 */
function GridView({
  groups,
  ctx,
  selection,
  sharedPaths,
  cutPaths,
  dropTarget,
  counts,
  focusPath,
  focusSeq,
}: {
  groups: Group[];
  ctx: RowContext;
  selection: Set<string>;
  sharedPaths: Set<string>;
  cutPaths: Set<string>;
  dropTarget: string | null;
  counts: Record<string, ChildCount | null>;
  focusPath: string | null;
  focusSeq: number;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusPath) return;
    // As in the list: an inline rename holds the focus; refocusing the row
    // would blur the input and cancel the edit.
    if (ctx.renamingPath) return;
    const el = root.current?.querySelector<HTMLElement>(
      `[data-entry-path="${CSS.escape(focusPath)}"]`,
    );
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, [focusPath, focusSeq, ctx.renamingPath]);

  const move = (key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight") => {
    const container = root.current;
    if (!container) return;
    const tiles = [
      ...container.querySelectorAll<HTMLElement>("[data-entry-path]"),
    ];
    const current = focusPath
      ? tiles.find((t) => t.getAttribute("data-entry-path") === focusPath)
      : tiles[0];
    if (!current) return;
    const from = current.getBoundingClientRect();
    const fx = from.left + from.width / 2;
    const fy = from.top + from.height / 2;
    let best: { el: HTMLElement; score: number } | null = null;
    for (const el of tiles) {
      if (el === current) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - fx;
      const dy = r.top + r.height / 2 - fy;
      const along =
        key === "ArrowUp"
          ? -dy
          : key === "ArrowDown"
            ? dy
            : key === "ArrowLeft"
              ? -dx
              : dx;
      if (along <= 1) continue;
      const across =
        key === "ArrowUp" || key === "ArrowDown" ? Math.abs(dx) : Math.abs(dy);
      const score = along + across * 3;
      if (!best || score < best.score) best = { el, score };
    }
    if (best) ctx.focusEntry(best.el.getAttribute("data-entry-path"));
  };

  return (
    <div
      ref={root}
      className="min-h-0 flex-1 overflow-auto p-4"
      onKeyDown={(e) => {
        if (!(
          e.key === "ArrowUp" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight"
        ))
          return;
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        move(e.key);
      }}
    >
      {groups.map((g) => (
        <section key={g.key} className="mb-4">
          {g.label && (
            <h3 className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
              {g.label}
              <span className="text-muted-foreground/60">
                {g.entries.length}
              </span>
            </h3>
          )}
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${ctx.tileSize.min}, 1fr))`,
            }}
          >
            {g.entries.map((entry) => (
              <GridTile
                key={entry.path}
                entry={entry}
                ctx={ctx}
                selected={selection.has(entry.path)}
                shared={sharedPaths.has(entry.path)}
                cut={cutPaths.has(entry.path)}
                isTarget={entry.is_dir && dropTarget === entry.path}
                focused={focusPath === entry.path}
                childCount={counts[entry.path]}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const GridTile = memo(function GridTile({
  entry,
  ctx,
  selected,
  shared,
  cut,
  isTarget,
  focused,
  childCount,
}: {
  entry: Entry;
  ctx: RowContext;
  selected: boolean;
  shared: boolean;
  cut: boolean;
  isTarget: boolean;
  focused: boolean;
  childCount: ChildCount | null | undefined;
}) {
  const { icon: Icon, color } = entryKind(entry);
  const tint = panelClasses(entry.color);
  const frameTint = frameClasses(entry.color);
  const linked = entry.ref != null;
  const renaming = ctx.renamingPath === entry.path;
  const p = entryPerms(entry, ctx.perms);
  const drag = moveDragProps(entry, ctx, p.delete, renaming);
  const touch = useTouchSelect(entry, ctx, ctx.hasSelection);
  return (
    <div
      role="button"
      tabIndex={focused ? 0 : -1}
      aria-selected={selected}
      data-entry-path={entry.path}
      className={`flex cursor-default flex-col gap-2 rounded-lg border p-2 text-center select-none focus:ring-2 focus:ring-primary ${cut ? CUT_CLASSES : "outline-none"
        } ${isTarget
          ? "border-primary bg-primary/15 ring-2 ring-primary"
          : selected
            ? "border-primary/40 bg-primary/10"
            : "border-transparent hover:border-border hover:bg-accent/60"
        }`}
      {...drag}
      {...touch}
      onFocus={() => ctx.focusEntry(entry.path)}
      onDoubleClick={() => {
        if (!isCoarsePointer()) ctx.actions.current.open(entry);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") ctx.actions.current.open(entry);
        else if (e.key === " ") {
          e.preventDefault();
          ctx.actions.current.select(entry, "toggle");
        }
      }}
    >
      <div className="relative">
        {canThumb(entry) ? (
          <Thumbnail
            entry={entry}
            className={`grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-muted/60 ${frameTint ?? ""
              }`}
          >
            <Icon className={`${ctx.tileSize.icon} ${color}`} />
          </Thumbnail>
        ) : (
          <div
            className={`grid aspect-square w-full place-items-center rounded-md ${tint ?? "bg-muted/60"
              }`}
          >
            <Icon
              className={
                tint
                  ? ctx.tileSize.icon
                  : `${ctx.tileSize.icon} ${color}`
              }
            />
          </div>
        )}
        {shared && (
          <span
            className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-background/85 text-primary shadow-sm backdrop-blur-sm"
            title="Shared"
          >
            <ShareIcon className="size-3.5" />
          </span>
        )}
        {linked && (
          <span
            className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-background/85 text-primary shadow-sm backdrop-blur-sm"
            title={`Reference to ${entry.ref}`}
          >
            <LinkIcon className="size-3.5" />
          </span>
        )}
        {selected && (
          <span className="coarse-only absolute bottom-1.5 left-1.5 size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
            <CheckIcon weight="bold" aria-hidden className="size-3.5" />
          </span>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="coarse-only absolute bottom-1 right-1 size-9 rounded-full bg-background/85 text-muted-foreground shadow-sm backdrop-blur-sm hover:bg-background"
          aria-label={`Actions for ${entry.name}`}
          onClick={(e) => {
            e.stopPropagation();
            openContextMenuAt(e.currentTarget);
          }}
        >
          <DotsThreeIcon weight="bold" />
        </Button>
      </div>
      <div className="min-w-0 px-1">
        {renaming ? (
          <RenameField
            entry={entry}
            ctx={ctx}
            className="h-8 w-full rounded border border-primary bg-background px-2 text-center text-sm outline-none"
          />
        ) : (
          <p
            className={`line-clamp-2 wrap-anywhere text-sm inline-block px-2 max-w-full rounded-md ${tint ?? "bg-none"}`}
            title={displayName(entry)}
          >
            {shortName(displayName(entry))}
          </p>
        )}
        {ctx.showLocation ? (
          <p
            className="truncate text-xs text-muted-foreground"
            title={locationLabel(entry.path)}
          >
            {locationLabel(entry.path)}
          </p>
        ) : (
          <p className="truncate text-xs tabular-nums text-muted-foreground">
            {entry.is_dir
              ? childLabel(childCount)
              : formatSize(entry.size)}
          </p>
        )}
      </div>
    </div>
  );
});

/**
 * NameDialog collects a single name for creating a folder or renaming an entry.
 */
function NameDialog({
  title,
  label,
  submitLabel,
  initial = "",
  paste = false,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  submitLabel: string;
  initial?: string;
  // paste shows a button that fills the field from the clipboard — for the
  // download dialog, where the value is a URL the user just copied.
  paste?: boolean;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    const name = value.trim();
    if (!name) {
      setErr("Enter a name.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await onSubmit(name);
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setValue(text);
        setErr("");
      }
    } catch {
      setErr("Could not read the clipboard. Paste with ⌘V instead.");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5 py-4">
            <Label htmlFor="entry-name">{label}</Label>
            <div className="relative">
              <Input
                id="entry-name"
                autoFocus
                value={value}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setValue(e.currentTarget.value)}
                aria-invalid={!!err}
                className={paste ? "pr-9" : undefined}
              />
              {paste && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  title="Paste from clipboard"
                  onClick={() => void pasteFromClipboard()}
                >
                  <ClipboardTextIcon />
                </Button>
              )}
            </div>
            {err && <p className="text-sm text-destructive">{err}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Working…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** DeleteDialog confirms a permanent removal of one or many entries. */
function DeleteDialog({
  entries,
  onConfirm,
  onClose,
}: {
  entries: Entry[];
  onConfirm: () => void;
  onClose: () => void;
}) {
  const many = entries.length > 1;
  const hasFolder = entries.some((e) => e.is_dir);
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {many ? `Move ${entries.length} items to trash?` : "Move to trash?"}
          </AlertDialogTitle>
          {!many && (
            <p
              className="truncate text-sm font-normal text-muted-foreground"
              title={entries[0]!.name}
            >
              “{entries[0]!.name}”
            </p>
          )}
          <AlertDialogDescription>
            {hasFolder
              ? "The folders and everything inside go to the trash. You can restore them from there, or empty the trash to remove them for good."
              : "It goes to the trash, where you can restore it or remove it for good."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Move to Trash
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * JobsPanel follows background copies, extractions and downloads. It sits
 * opposite the transfers panel so the two never overlap, and clears once nothing
 * is left running. A download can be paused, resumed or cancelled from here; the
 * others can be cancelled.
 */
function JobsPanel({
  jobs,
  onClear,
  onPause,
  onResume,
  onCancel,
}: {
  jobs: TrackedJob[];
  onClear: () => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
  onCancel: (id: number) => void;
}) {
  if (jobs.length === 0) return null;
  const active = jobs.filter(
    (j) =>
      j.status === "pending" || j.status === "running" || j.status === "paused",
  ).length;

  return (
    <div className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-card p-4 shadow-lg">
      <div className="flex items-center">
        <p className="text-sm font-medium">
          {active > 0 ? `Working: ${active} active` : "Tasks"}
        </p>
        {active === 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={onClear}
          >
            Clear
          </Button>
        )}
      </div>

      <div className="mt-2 max-h-72 space-y-2 overflow-auto">
        {jobs.map((job) => {
          const inFlight = job.status === "running" || job.status === "pending";
          const paused = job.status === "paused";
          // A download alone can pause/resume; the rest only cancel.
          const canPause = job.kind === "fetch";
          const right =
            job.status === "failed"
              ? "Failed"
              : job.status === "cancelled"
                ? "Cancelled"
                : job.status === "done"
                  ? "Done"
                  : paused
                    ? "Paused"
                    : job.bytesTotal > 0
                      ? `${Math.round(job.progress * 100)}%`
                      : formatSize(job.bytesDone);
          return (
            <div key={job.id} className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">
                  {job.name}
                </span>
                <span
                  className={`shrink-0 text-xs tabular-nums ${
                    job.status === "failed"
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  {right}
                </span>
                {(inFlight || paused) && canPause && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0"
                    title={paused ? "Resume" : "Pause"}
                    onClick={() =>
                      paused ? onResume(job.id) : onPause(job.id)
                    }
                  >
                    {paused ? (
                      <PlayIcon className="size-3.5" />
                    ) : (
                      <PauseIcon className="size-3.5" />
                    )}
                  </Button>
                )}
                {(inFlight || paused) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0"
                    title="Cancel"
                    onClick={() => onCancel(job.id)}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                )}
              </div>
              {(inFlight || paused) && <Progress value={job.progress * 100} />}
              {job.status === "running" && job.speed > 0 && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  {formatSize(job.speed)}/s
                  {job.bytesTotal > 0 &&
                    ` · ${formatSize(job.bytesDone)} / ${formatSize(job.bytesTotal)}`}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Transfers is a persistent panel rather than a toast: an upload is a state,
 * not an event — it outlives navigation.
 */
function Transfers({
  onClear,
  onCancel,
  onCancelTransfer,
}: {
  onClear: () => void;
  onCancel: () => void;
  onCancelTransfer: (id: string) => void;
}) {
  const transfers = useTransfers();
  if (transfers.length === 0) return null;
  const remaining = transfers.filter(
    (t) => t.status === "uploading" || t.status === "queued",
  ).length;
  const busy = remaining > 0;

  return (
    <div className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-card p-4 shadow-lg">
      <div className="flex items-center">
        <p className="text-sm font-medium">
          {busy ? `Uploading: ${remaining} left` : "Transfers"}
        </p>
        {busy ? (
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-7"
            aria-label="Cancel uploads"
            title="Cancel uploads"
            onClick={onCancel}
          >
            <XIcon className="size-4" />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={onClear}
          >
            Clear
          </Button>
        )}
      </div>

      <div className="mt-2 max-h-64 space-y-2 overflow-x-hidden overflow-y-auto">
        {transfers.map((transfer) => (
          <div key={transfer.id} className="space-y-1">
            <div className="flex items-center gap-4">
              <span
                className={`min-w-0 flex-1 truncate text-sm ${
                  transfer.status === "queued" ? "text-muted-foreground" : ""
                } ${transfer.status === "cancelled" ? "text-muted-foreground line-through" : ""}`}
              >
                {transfer.name}
              </span>
              <span
                className={`shrink-0 text-xs tabular-nums ${
                  transfer.status === "error"
                    ? "text-destructive"
                    : "text-muted-foreground"
                }`}
              >
                {transfer.status === "error"
                  ? (transfer.error ?? "failed")
                  : transfer.status === "queued"
                    ? "Waiting…"
                    : transfer.status === "done"
                      ? "Done"
                      : transfer.status === "cancelled"
                        ? "Cancelled"
                        : `${formatSize(transfer.sent)} / ${formatSize(transfer.total)}`}
              </span>
              {(transfer.status === "uploading" ||
                transfer.status === "queued") && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 shrink-0"
                  aria-label={`Cancel ${transfer.name}`}
                  title={`Cancel ${transfer.name}`}
                  onClick={() => onCancelTransfer(transfer.id)}
                >
                  <XIcon className="size-3.5" />
                </Button>
              )}
            </div>
            {transfer.status === "uploading" && (
              <div className="flex items-center gap-2">
                <Progress
                  value={
                    transfer.total ? (transfer.sent / transfer.total) * 100 : 0
                  }
                  className="flex-1"
                />
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {transfer.speed ? `${formatSize(transfer.speed)}/s` : "…"}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
