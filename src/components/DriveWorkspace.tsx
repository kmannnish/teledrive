"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import { supabase } from "@/lib/supabase";
import { createOrGetClient } from "@/lib/telegram-client";
import {
  deleteMessagesFromChannel,
  downloadFileFromChannel,
  fetchChannelMediaMessages,
  renameChannelTitle,
  uploadFileToChannel,
} from "@/lib/telegram-drive";
import { decryptBlobFromVault, encryptFileForVault } from "@/lib/crypto-vault";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileText,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Menu,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Star,
  Trash2,
  Unlock,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

interface DriveFolder {
  id: string;
  parent_id: string | null;
  name: string;
  is_trashed: boolean;
  is_starred?: boolean;
  created_at: string;
}

interface DriveFile {
  id: string;
  folder_id: string | null;
  name: string;
  size_bytes: number;
  mime_type: string;
  telegram_channel_id: string;
  telegram_message_ids: number[];
  thumbnail_url?: string | null;
  is_trashed: boolean;
  is_starred?: boolean;
  is_encrypted?: boolean;
  created_at: string;
}

interface TransferTask {
  id: string;
  name: string;
  type: "upload" | "download";
  progress: number;
  status: "active" | "done" | "error";
  error?: string;
  retryPayload?: { file: File; folderSegments: string[] };
}

type Section = "drive" | "recent" | "starred" | "trash";

interface DriveWorkspaceProps {
  userId: string;
  channelId: string;
  storageQuotaBytes?: number | null;
  onReconnectTelegram: () => void;
}

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

async function generateImageThumbnail(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
      URL.revokeObjectURL(url);
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function formatSpeed(bytesPerSec: number) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

function formatEta(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "calculating...";
  const s = Math.ceil(seconds);
  if (s < 60) return `~${s}s left`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `~${m}m ${remS}s left`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `~${h}h ${remM}m left`;
}

function getFileIcon(mime: string) {
  if (mime.startsWith("image/")) return <ImageIcon className="w-5 h-5 text-rose-500" />;
  if (mime.startsWith("video/")) return <Film className="w-5 h-5 text-purple-500" />;
  if (mime.startsWith("audio/")) return <FileAudio className="w-5 h-5 text-amber-500" />;
  if (mime.includes("pdf") || mime.startsWith("text/"))
    return <FileText className="w-5 h-5 text-blue-500" />;
  if (mime.includes("zip") || mime.includes("rar") || mime.includes("tar"))
    return <FileArchive className="w-5 h-5 text-emerald-600" />;
  return <FileIcon className="w-5 h-5 text-slate-500" />;
}

export default function DriveWorkspace({
  userId,
  channelId,
  storageQuotaBytes = null,
  onReconnectTelegram,
}: DriveWorkspaceProps) {
  const [section, setSection] = useState<Section>("drive");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: "My Drive" },
  ]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [totalUsedBytes, setTotalUsedBytes] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [isDraggingExternal, setIsDraggingExternal] = useState(false);
  const [dragOverTargetId, setDragOverTargetId] = useState<string | null>(null);
  const [selectedItems, setSelectedItems] = useState<
    { kind: "folder" | "file"; id: string }[]
  >([]);
  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    additive: boolean;
    baseSelected: { kind: "folder" | "file"; id: string }[];
  } | null>(null);
  const lastSelectedRef = useRef<{ kind: "folder" | "file"; id: string } | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const marqueeMovedRef = useRef(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: "folder" | "file";
    item: DriveFolder | DriveFile;
  } | null>(null);
  const [bgContextMenu, setBgContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [transfers, setTransfers] = useState<TransferTask[]>([]);
  const [uploadBatch, setUploadBatch] = useState<{
    totalFiles: number;
    completedFiles: number;
    totalBytes: number;
    completedBytes: number;
    currentFileBytes: number;
    startTime: number;
  } | null>(null);
  const [preview, setPreview] = useState<{
    file: DriveFile;
    url: string | null;
    textContent?: string | null;
    loading: boolean;
    zoom: number;
    rotation: number;
    panX: number;
    panY: number;
  } | null>(null);
  const previewDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const previewPinchDistRef = useRef<number | null>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [vaultPassword, setVaultPassword] = useState("");
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [vaultInput, setVaultInput] = useState("");
  const [infoItem, setInfoItem] = useState<{
    kind: "folder" | "file";
    item: DriveFolder | DriveFile;
  } | null>(null);
  const [modal, setModal] = useState<
    | { type: "new-folder"; value: string }
    | { type: "rename"; table: "folders" | "files"; id: string; value: string }
    | { type: "rename-channel"; value: string }
    | { type: "confirm-delete"; kind: "file" | "folder"; item: DriveFile | DriveFolder }
    | null
  >(null);
  const [error, setError] = useState("");
  const [syncMessage, setSyncMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [initializedUrl, setInitializedUrl] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const cancelledTasksRef = useRef<Set<string>>(new Set());
  const cancelAllUploadsRef = useRef(false);

  // Sync URL query params so refreshing stays in the exact subfolder/section
  const syncUrl = useCallback((nextSection: Section, nextFolderId: string | null) => {
    const url = new URL(window.location.href);
    if (nextSection === "drive") url.searchParams.delete("section");
    else url.searchParams.set("section", nextSection);

    if (nextFolderId && nextSection === "drive") url.searchParams.set("folder", nextFolderId);
    else url.searchParams.delete("folder");

    window.history.replaceState(null, "", url.toString());
  }, []);

  // Restore folder & breadcrumbs from URL on initial load
  useEffect(() => {
    async function restoreFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const urlSection = (params.get("section") as Section) || "drive";
      const urlFolder = params.get("folder");

      if (["drive", "recent", "starred", "trash"].includes(urlSection)) {
        setSection(urlSection);
      }

      if (urlSection === "drive" && urlFolder) {
        const trail: { id: string | null; name: string }[] = [];
        let cursor: string | null = urlFolder;
        let safety = 0;

        while (cursor && safety < 20) {
          const res: { data: { id: string; name: string; parent_id: string | null } | null } =
            await supabase
              .from("folders")
              .select("id, name, parent_id")
              .eq("id", cursor)
              .eq("user_id", userId)
              .single();

          if (!res.data) break;
          trail.unshift({ id: res.data.id, name: res.data.name });
          cursor = res.data.parent_id;
          safety++;
        }

        if (trail.length > 0) {
          setCurrentFolderId(urlFolder);
          setBreadcrumbs([{ id: null, name: "My Drive" }, ...trail]);
        }
      }

      setInitializedUrl(true);
    }

    restoreFromUrl();
  }, [userId]);

  const loadItems = useCallback(async (silent = false) => {
    if (!initializedUrl) return;
    if (!silent) setLoading(true);
    setError("");
    const isTrashed = section === "trash";

    let folderQuery = supabase
      .from("folders")
      .select("*")
      .eq("user_id", userId)
      .eq("is_trashed", isTrashed)
      .order("name", { ascending: true });

    let fileQuery = supabase
      .from("files")
      .select("*")
      .eq("user_id", userId)
      .eq("is_trashed", isTrashed)
      .order("created_at", { ascending: false });

    if (section === "starred") {
      folderQuery = folderQuery.eq("is_starred", true);
      fileQuery = fileQuery.eq("is_starred", true);
    } else if (section === "recent") {
      folderQuery = folderQuery.limit(0);
      fileQuery = fileQuery.limit(50);
    } else if (section === "drive" && !searchQuery.trim()) {
      folderQuery = currentFolderId
        ? folderQuery.eq("parent_id", currentFolderId)
        : folderQuery.is("parent_id", null);

      fileQuery = currentFolderId
        ? fileQuery.eq("folder_id", currentFolderId)
        : fileQuery.is("folder_id", null);
    }

    if (searchQuery.trim()) {
      const q = `%${searchQuery.trim()}%`;
      folderQuery = folderQuery.ilike("name", q);
      fileQuery = fileQuery.ilike("name", q);
    }

    const [{ data: folderData, error: fErr }, { data: fileData, error: fiErr }, { data: allSizes }] =
      await Promise.all([
        folderQuery,
        fileQuery,
        supabase.from("files").select("size_bytes").eq("user_id", userId),
      ]);

    if (fErr || fiErr) {
      setError(fErr?.message || fiErr?.message || "Failed to load drive items.");
    } else {
      setFolders(folderData || []);
      setFiles(fileData || []);
    }

    if (allSizes) {
      const total = allSizes.reduce((acc, row) => acc + (Number(row.size_bytes) || 0), 0);
      setTotalUsedBytes(total);
    }

    setLoading(false);
  }, [userId, section, currentFolderId, searchQuery, initializedUrl]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // Auto-update Info Drawer when clicking another file/folder while it's open
  useEffect(() => {
    if (!infoItem || selectedItems.length === 0) return;
    const first = selectedItems[0];
    if (infoItem.kind === first.kind && infoItem.item.id === first.id) return;
    const found =
      first.kind === "folder"
        ? folders.find((f) => f.id === first.id)
        : files.find((f) => f.id === first.id);
    if (found) {
      setInfoItem({ kind: first.kind, item: found });
    }
  }, [selectedItems, infoItem, folders, files]);

  // Close context menu on outside click or Escape + File Manager shortcuts
  useEffect(() => {
    function handleClick() {
      setContextMenu(null);
      setBgContextMenu(null);
      setShowNewMenu(false);
    }
    function handleKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        setContextMenu(null);
        setBgContextMenu(null);
        setShowNewMenu(false);
        setSelectedItems([]);
        setModal(null);
        if (preview) {
          if (preview.url) URL.revokeObjectURL(preview.url);
          setPreview(null);
        }
        return;
      }

      if (preview) {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          navigatePreview(1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          navigatePreview(-1);
        }
        return;
      }

      if (isTyping || modal) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const all: { kind: "folder" | "file"; id: string }[] = [
          ...folders.map((f) => ({ kind: "folder" as const, id: f.id })),
          ...files.map((f) => ({ kind: "file" as const, id: f.id })),
        ];
        setSelectedItems(all);
      } else if (e.key === "Delete" && selectedItems.length > 0 && section !== "trash") {
        e.preventDefault();
        handleBulkTrash(true);
      } else if (e.key === "F2" && selectedItems.length === 1 && section !== "trash") {
        e.preventDefault();
        const sel = selectedItems[0];
        if (sel.kind === "folder") {
          const f = folders.find((x) => x.id === sel.id);
          if (f) handleRename("folders", f.id, f.name);
        } else {
          const f = files.find((x) => x.id === sel.id);
          if (f) handleRename("files", f.id, f.name);
        }
      } else if (e.key === "Enter" && selectedItems.length === 1 && section !== "trash") {
        const sel = selectedItems[0];
        if (sel.kind === "folder") {
          const f = folders.find((x) => x.id === sel.id);
          if (f) openFolder(f);
        } else {
          const f = files.find((x) => x.id === sel.id);
          if (f && canPreview(f.mime_type, f.name)) {
            handleDownload(f, true);
          }
        }
      }
    }
    function handleBlurOrDragEnd() {
      setIsDraggingExternal(false);
    }
    window.addEventListener("click", handleClick);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("blur", handleBlurOrDragEnd);
    window.addEventListener("dragend", handleBlurOrDragEnd);
    return () => {
      window.removeEventListener("click", handleClick);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("blur", handleBlurOrDragEnd);
      window.removeEventListener("dragend", handleBlurOrDragEnd);
    };
  });

  // Marquee (rubber-band) mouse drag selection
  useEffect(() => {
    if (!marquee) return;

    function onMouseMove(e: MouseEvent) {
      setMarquee((prev) => {
        if (!prev) return null;
        const next = { ...prev, currentX: e.clientX, currentY: e.clientY };
        const dx = Math.abs(next.currentX - next.startX);
        const dy = Math.abs(next.currentY - next.startY);
        if (dx > 4 || dy > 4) {
          marqueeMovedRef.current = true;
          const box = {
            left: Math.min(next.startX, next.currentX),
            right: Math.max(next.startX, next.currentX),
            top: Math.min(next.startY, next.currentY),
            bottom: Math.max(next.startY, next.currentY),
          };
          const hits: { kind: "folder" | "file"; id: string }[] = [];
          const nodes = workspaceRef.current?.querySelectorAll<HTMLElement>("[data-drive-item]");
          nodes?.forEach((node) => {
            const rect = node.getBoundingClientRect();
            const intersects =
              box.left < rect.right &&
              box.right > rect.left &&
              box.top < rect.bottom &&
              box.bottom > rect.top;
            if (intersects) {
              const raw = node.dataset.driveItem || "";
              const [kind, id] = raw.split(":");
              if ((kind === "folder" || kind === "file") && id) {
                hits.push({ kind, id });
              }
            }
          });
          if (next.additive) {
            const merged = new Map<string, { kind: "folder" | "file"; id: string }>();
            for (const item of next.baseSelected) {
              merged.set(`${item.kind}:${item.id}`, item);
            }
            for (const item of hits) {
              merged.set(`${item.kind}:${item.id}`, item);
            }
            setSelectedItems(Array.from(merged.values()));
          } else {
            setSelectedItems(hits);
          }
        }
        return next;
      });
    }

    function onMouseUp() {
      setMarquee(null);
      setTimeout(() => {
        marqueeMovedRef.current = false;
      }, 0);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [marquee]);

  // Non-passive wheel listener on preview to block browser page zoom on trackpad pinch / scroll
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || !preview) return;

    function handleNativeWheel(e: WheelEvent) {
      if (!preview?.file.mime_type.startsWith("image/")) return;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setPreview((p) => {
        if (!p) return null;
        const nextZoom = Math.min(5, Math.max(0.25, Number((p.zoom + delta).toFixed(2))));
        return {
          ...p,
          zoom: nextZoom,
          ...(nextZoom <= 1 ? { panX: 0, panY: 0 } : {}),
        };
      });
    }

    el.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleNativeWheel);
    };
  }, [preview?.file.id]);

  function switchSection(next: Section) {
    setSection(next);
    setSelectedItems([]);
    setSearchQuery("");
    if (next === "drive") {
      setCurrentFolderId(null);
      setBreadcrumbs([{ id: null, name: "My Drive" }]);
      syncUrl("drive", null);
    } else {
      syncUrl(next, null);
    }
  }

  function openFolder(folder: DriveFolder) {
    setSearchQuery("");
    setSelectedItems([]);
    setSection("drive");
    setCurrentFolderId(folder.id);
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    syncUrl("drive", folder.id);
  }

  function navigateBreadcrumb(index: number) {
    const target = breadcrumbs[index];
    setSelectedItems([]);
    setCurrentFolderId(target.id);
    setBreadcrumbs(breadcrumbs.slice(0, index + 1));
    syncUrl("drive", target.id);
  }

  function isItemSelected(kind: "folder" | "file", id: string) {
    return selectedItems.some((item) => item.kind === kind && item.id === id);
  }

  function handleSelectClick(
    e: React.MouseEvent,
    kind: "folder" | "file",
    id: string
  ) {
    e.stopPropagation();
    const ordered: { kind: "folder" | "file"; id: string }[] = [
      ...folders.map((f) => ({ kind: "folder" as const, id: f.id })),
      ...files.map((f) => ({ kind: "file" as const, id: f.id })),
    ];

    if (e.shiftKey && lastSelectedRef.current) {
      const startIdx = ordered.findIndex(
        (x) =>
          x.kind === lastSelectedRef.current?.kind &&
          x.id === lastSelectedRef.current?.id
      );
      const endIdx = ordered.findIndex((x) => x.kind === kind && x.id === id);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedItems(ordered.slice(from, to + 1));
        return;
      }
    }

    if (e.ctrlKey || e.metaKey) {
      setSelectedItems((prev) =>
        prev.some((item) => item.kind === kind && item.id === id)
          ? prev.filter((item) => !(item.kind === kind && item.id === id))
          : [...prev, { kind, id }]
      );
      lastSelectedRef.current = { kind, id };
    } else {
      setSelectedItems([{ kind, id }]);
      lastSelectedRef.current = { kind, id };
    }
  }

  function handleSelectAll() {
    const all: { kind: "folder" | "file"; id: string }[] = [
      ...folders.map((f) => ({ kind: "folder" as const, id: f.id })),
      ...files.map((f) => ({ kind: "file" as const, id: f.id })),
    ];
    setSelectedItems(all);
  }

  async function handleBulkTrash(toTrash: boolean) {
    const folderIds = selectedItems.filter((i) => i.kind === "folder").map((i) => i.id);
    const fileIds = selectedItems.filter((i) => i.kind === "file").map((i) => i.id);
    await Promise.all([
      folderIds.length
        ? supabase.from("folders").update({ is_trashed: toTrash }).in("id", folderIds)
        : Promise.resolve(),
      fileIds.length
        ? supabase.from("files").update({ is_trashed: toTrash }).in("id", fileIds)
        : Promise.resolve(),
    ]);
    setSelectedItems([]);
    loadItems();
  }

  async function handleBulkStar(starred: boolean) {
    const folderIds = selectedItems.filter((i) => i.kind === "folder").map((i) => i.id);
    const fileIds = selectedItems.filter((i) => i.kind === "file").map((i) => i.id);
    await Promise.all([
      folderIds.length
        ? supabase.from("folders").update({ is_starred: starred }).in("id", folderIds)
        : Promise.resolve(),
      fileIds.length
        ? supabase.from("files").update({ is_starred: starred }).in("id", fileIds)
        : Promise.resolve(),
    ]);
    loadItems();
  }

  function handleCreateFolder() {
    setShowNewMenu(false);
    setModal({ type: "new-folder", value: "" });
  }

  async function submitModal(e: React.FormEvent) {
    e.preventDefault();
    if (!modal) return;

    if (modal.type === "new-folder") {
      const name = modal.value.trim();
      if (!name) return;
      const { error: insertErr } = await supabase.from("folders").insert({
        user_id: userId,
        parent_id: currentFolderId,
        name,
      });
      setModal(null);
      if (insertErr) setError(insertErr.message);
      else loadItems();
    } else if (modal.type === "rename") {
      const name = modal.value.trim();
      if (!name) return;
      await supabase.from(modal.table).update({ name }).eq("id", modal.id);
      setModal(null);
      loadItems();
    } else if (modal.type === "rename-channel") {
      const title = modal.value.trim();
      if (!title) return;
      try {
        const tgClient = await createOrGetClient(userId);
        await renameChannelTitle(tgClient, channelId, title);
        setModal(null);
        setSyncMessage(`Vault channel renamed to "${title}"!`);
        setTimeout(() => setSyncMessage(""), 4000);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to rename channel.");
      }
    }
  }

  async function handleMoveItem(
    kind: "folder" | "file",
    itemId: string,
    targetFolderId: string | null
  ) {
    if (kind === "folder" && itemId === targetFolderId) return;
    const table = kind === "folder" ? "folders" : "files";
    const field = kind === "folder" ? "parent_id" : "folder_id";

    const { error: moveErr } = await supabase
      .from(table)
      .update({ [field]: targetFolderId })
      .eq("id", itemId);

    if (moveErr) setError(moveErr.message);
    else loadItems();
  }

  async function handleStarToggle(kind: "folder" | "file", item: DriveFolder | DriveFile) {
    const table = kind === "folder" ? "folders" : "files";
    const { error: starErr } = await supabase
      .from(table)
      .update({ is_starred: !item.is_starred })
      .eq("id", item.id);

    if (starErr) {
      setError("Run the Starred SQL update in Supabase if you haven't added is_starred yet.");
    } else {
      loadItems();
    }
  }

  async function ensureFolderPath(
    segments: string[],
    baseFolderId: string | null,
    cache: Map<string, string>
  ): Promise<string | null> {
    let parentId = baseFolderId;
    let builtPath = "";

    for (const segment of segments) {
      builtPath = builtPath ? `${builtPath}/${segment}` : segment;
      const cached = cache.get(builtPath);
      if (cached) {
        parentId = cached;
        continue;
      }

      // Check if folder already exists under parentId
      let existingQuery = supabase
        .from("folders")
        .select("id")
        .eq("user_id", userId)
        .eq("name", segment)
        .eq("is_trashed", false);

      existingQuery = parentId
        ? existingQuery.eq("parent_id", parentId)
        : existingQuery.is("parent_id", null);

      const { data: existing } = await existingQuery.maybeSingle();
      if (existing?.id) {
        cache.set(builtPath, existing.id);
        parentId = existing.id;
        continue;
      }

      const { data: created, error: createErr } = await supabase
        .from("folders")
        .insert({
          user_id: userId,
          parent_id: parentId,
          name: segment,
        })
        .select("id")
        .single();

      if (createErr || !created) {
        throw new Error(createErr?.message || `Failed to create folder ${segment}`);
      }
      cache.set(builtPath, created.id);
      parentId = created.id;
    }

    return parentId;
  }

  async function uploadEntriesWithPaths(
    entries: { file: File; folderSegments: string[] }[]
  ) {
    if (entries.length === 0) return;
    setShowNewMenu(false);
    setError("");

    let tgClient;
    try {
      tgClient = await createOrGetClient(userId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not connect to Telegram.");
      return;
    }

    const folderCache = new Map<string, string>();
    const baseFolderId = currentFolderId;
    cancelAllUploadsRef.current = false;

    const totalBytes = entries.reduce((sum, e) => sum + e.file.size, 0);
    if (storageQuotaBytes != null && totalUsedBytes + totalBytes > storageQuotaBytes) {
      setError(
        `Storage quota exceeded. You have ${formatBytes(
          Math.max(0, storageQuotaBytes - totalUsedBytes)
        )} remaining.`
      );
      return;
    }

    const startTime = Date.now();
    let completedBytes = 0;
    let completedFiles = 0;

    setUploadBatch({
      totalFiles: entries.length,
      completedFiles: 0,
      totalBytes,
      completedBytes: 0,
      currentFileBytes: 0,
      startTime,
    });

    for (const { file, folderSegments } of entries) {
      if (cancelAllUploadsRef.current) break;

      const taskId = `${Date.now()}-${Math.random()}`;
      setTransfers((prev) => [
        ...prev,
        {
          id: taskId,
          name: file.name,
          type: "upload",
          progress: 0,
          status: "active",
          retryPayload: { file, folderSegments },
        },
      ]);

      try {
        const isCancelled = () =>
          cancelAllUploadsRef.current || cancelledTasksRef.current.has(taskId);

        const targetFolderId =
          folderSegments.length > 0
            ? await ensureFolderPath(folderSegments, baseFolderId, folderCache)
            : baseFolderId;

        const useVault = Boolean(vaultPassword);
        const fileToSend = useVault ? await encryptFileForVault(file, vaultPassword) : file;

        const [messageIds, thumbnailUrl] = await Promise.all([
          uploadFileToChannel(
            tgClient,
            channelId,
            fileToSend,
            (percent) => {
              setTransfers((prev) =>
                prev.map((t) => (t.id === taskId ? { ...t, progress: percent } : t))
              );
              setUploadBatch((prev) =>
                prev
                  ? {
                      ...prev,
                      currentFileBytes: Math.round((percent / 100) * file.size),
                    }
                  : null
              );
            },
            isCancelled
          ),
          useVault ? Promise.resolve(null) : generateImageThumbnail(file),
        ]);

        if (isCancelled()) throw new Error("Upload cancelled");

        const { error: dbErr } = await supabase.from("files").insert({
          user_id: userId,
          folder_id: targetFolderId,
          name: file.name,
          size_bytes: file.size,
          mime_type: file.type || "application/octet-stream",
          telegram_channel_id: channelId,
          telegram_message_ids: messageIds,
          thumbnail_url: thumbnailUrl,
          is_encrypted: useVault,
        });

        if (dbErr) throw new Error(dbErr.message);

        completedBytes += file.size;
        completedFiles += 1;
        setUploadBatch((prev) =>
          prev
            ? {
                ...prev,
                completedFiles,
                completedBytes,
                currentFileBytes: 0,
              }
            : null
        );

        setTransfers((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, progress: 100, status: "done" } : t))
        );
        loadItems(true);
      } catch (err: unknown) {
        completedFiles += 1;
        setUploadBatch((prev) =>
          prev
            ? {
                ...prev,
                completedFiles,
                currentFileBytes: 0,
              }
            : null
        );
        const msg = err instanceof Error ? err.message : "Upload failed";
        setTransfers((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: "error", error: msg } : t))
        );
      }
    }

    loadItems(true);
  }

  async function handleUploadFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const entries = Array.from(fileList).map((file) => {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
      const parts = rel ? rel.split("/").filter(Boolean) : [];
      const folderSegments = parts.length > 1 ? parts.slice(0, -1) : [];
      return { file, folderSegments };
    });
    await uploadEntriesWithPaths(entries);
  }

  async function traverseDataTransferItems(items: DataTransferItemList) {
    const entries: { file: File; folderSegments: string[] }[] = [];
    const emptyFolderPaths: string[][] = [];

    async function readEntry(entry: FileSystemEntry, pathSegments: string[]) {
      if (entry.isFile) {
        const fileEntry = entry as FileSystemFileEntry;
        const file = await new Promise<File>((resolve, reject) =>
          fileEntry.file(resolve, reject)
        );
        entries.push({ file, folderSegments: pathSegments });
      } else if (entry.isDirectory) {
        const dirEntry = entry as FileSystemDirectoryEntry;
        const nextPath = [...pathSegments, entry.name];
        const reader = dirEntry.createReader();
        const children: FileSystemEntry[] = [];

        while (true) {
          const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
            reader.readEntries(resolve, reject)
          );
          if (batch.length === 0) break;
          children.push(...batch);
        }

        if (children.length === 0) {
          emptyFolderPaths.push(nextPath);
        } else {
          for (const child of children) {
            await readEntry(child, nextPath);
          }
        }
      }
    }

    const roots: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry?.();
      if (entry) roots.push(entry);
    }

    for (const root of roots) {
      await readEntry(root, []);
    }

    if (emptyFolderPaths.length > 0) {
      const cache = new Map<string, string>();
      for (const segs of emptyFolderPaths) {
        await ensureFolderPath(segs, currentFolderId, cache);
      }
      loadItems();
    }

    if (entries.length > 0) {
      await uploadEntriesWithPaths(entries);
    }
  }

  function isTextFile(mime: string, name: string) {
    if (mime.startsWith("text/") || mime === "application/json") return true;
    return /\.(txt|md|json|csv|js|ts|tsx|jsx|py|html|css|log|xml|yml|yaml|sql)$/i.test(name);
  }

  async function resolveDecryptedBlob(file: DriveFile, rawBlob: Blob): Promise<Blob> {
    if (!file.is_encrypted) return rawBlob;
    if (!vaultPassword) {
      setShowVaultModal(true);
      throw new Error("Enter your Vault Password first to decrypt this file.");
    }
    return decryptBlobFromVault(rawBlob, vaultPassword, file.mime_type);
  }

  async function openPreviewFile(file: DriveFile) {
    setPreview((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return {
        file,
        url: null,
        textContent: null,
        loading: true,
        zoom: 1,
        rotation: 0,
        panX: 0,
        panY: 0,
      };
    });

    try {
      const tgClient = await createOrGetClient(userId);
      const rawBlob = await downloadFileFromChannel(
        tgClient,
        file.telegram_channel_id,
        file.telegram_message_ids,
        file.mime_type
      );
      const blob = await resolveDecryptedBlob(file, rawBlob);

      if (isTextFile(file.mime_type, file.name)) {
        const text = await blob.text();
        setPreview((prev) =>
          prev && prev.file.id === file.id
            ? { ...prev, textContent: text, loading: false }
            : prev
        );
        return;
      }

      const url = URL.createObjectURL(blob);
      setPreview((prev) =>
        prev && prev.file.id === file.id ? { ...prev, url, loading: false } : prev
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load preview");
      setPreview(null);
    }
  }

  function navigatePreview(direction: 1 | -1) {
    if (!preview) return;
    const previewable = files.filter((f) => canPreview(f.mime_type, f.name));
    if (previewable.length <= 1) return;
    const idx = previewable.findIndex((f) => f.id === preview.file.id);
    if (idx === -1) return;
    const nextIdx = (idx + direction + previewable.length) % previewable.length;
    openPreviewFile(previewable[nextIdx]);
  }

  async function handleDownload(file: DriveFile, previewOnly = false) {
    if (previewOnly) {
      await openPreviewFile(file);
      return;
    }

    const taskId = `${Date.now()}-${Math.random()}`;
    setTransfers((prev) => [
      ...prev,
      { id: taskId, name: file.name, type: "download", progress: 0, status: "active" },
    ]);

    try {
      const tgClient = await createOrGetClient(userId);
      const rawBlob = await downloadFileFromChannel(
        tgClient,
        file.telegram_channel_id,
        file.telegram_message_ids,
        file.mime_type,
        (percent) => {
          setTransfers((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, progress: percent } : t))
          );
        }
      );

      const blob = await resolveDecryptedBlob(file, rawBlob);

      setTransfers((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, progress: 100, status: "done" } : t))
      );

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Download failed";
      setTransfers((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: "error", error: msg } : t))
      );
    }
  }

  function handleRename(table: "folders" | "files", id: string, currentName: string) {
    setModal({ type: "rename", table, id, value: currentName });
  }

  async function handleTrashToggle(table: "folders" | "files", id: string, toTrash: boolean) {
    await supabase.from(table).update({ is_trashed: toTrash }).eq("id", id);
    loadItems();
  }

  function handleDeleteForeverFile(file: DriveFile) {
    setModal({ type: "confirm-delete", kind: "file", item: file });
  }

  function handleDeleteForeverFolder(folder: DriveFolder) {
    setModal({ type: "confirm-delete", kind: "folder", item: folder });
  }

  async function collectAllFilesInFolder(folderId: string): Promise<DriveFile[]> {
    const [{ data: subFiles }, { data: subFolders }] = await Promise.all([
      supabase.from("files").select("*").eq("user_id", userId).eq("folder_id", folderId),
      supabase.from("folders").select("id").eq("user_id", userId).eq("parent_id", folderId),
    ]);

    const all: DriveFile[] = subFiles || [];
    for (const sub of subFolders || []) {
      const nested = await collectAllFilesInFolder(sub.id);
      all.push(...nested);
    }
    return all;
  }

  async function permanentlyDeleteFoldersAndFiles(folderIds: string[], directFiles: DriveFile[]) {
    const allFiles: DriveFile[] = [...directFiles];
    for (const fId of folderIds) {
      const nested = await collectAllFilesInFolder(fId);
      allFiles.push(...nested);
    }

    const msgIds = allFiles.flatMap((f) => f.telegram_message_ids || []);
    if (msgIds.length > 0) {
      try {
        const tgClient = await createOrGetClient(userId);
        await deleteMessagesFromChannel(tgClient, channelId, msgIds);
      } catch (tgErr) {
        console.error("Telegram delete warning:", tgErr);
      }
    }

    const fileIds = allFiles.map((f) => f.id);
    if (fileIds.length > 0) {
      const { error: delFileErr } = await supabase.from("files").delete().in("id", fileIds);
      if (delFileErr) {
        setError(delFileErr.message);
        return;
      }
    }
    if (folderIds.length > 0) {
      const { error: delFolderErr } = await supabase
        .from("folders")
        .delete()
        .in("id", folderIds);
      if (delFolderErr) {
        setError(delFolderErr.message);
        return;
      }
    }
  }

  async function confirmPermanentDelete() {
    if (!modal || modal.type !== "confirm-delete" || deleting) return;
    setDeleting(true);
    try {
      if (modal.kind === "file") {
        await permanentlyDeleteFoldersAndFiles([], [modal.item as DriveFile]);
      } else {
        await permanentlyDeleteFoldersAndFiles([(modal.item as DriveFolder).id], []);
      }
      setModal(null);
      await loadItems();
    } finally {
      setDeleting(false);
    }
  }

  async function handleSyncFromTelegram() {
    if (syncing) return;
    setSyncing(true);
    setError("");
    setSyncMessage("");

    try {
      const tgClient = await createOrGetClient(userId);
      const [channelItems, { data: existingRows, error: fetchErr }] = await Promise.all([
        fetchChannelMediaMessages(tgClient, channelId, 100),
        supabase.from("files").select("telegram_message_ids").eq("user_id", userId),
      ]);

      if (fetchErr) throw new Error(fetchErr.message);

      const knownIds = new Set<number>();
      for (const row of existingRows || []) {
        for (const id of row.telegram_message_ids || []) {
          knownIds.add(Number(id));
        }
      }

      const newItems = channelItems.filter((item) => !knownIds.has(item.messageId));
      if (newItems.length === 0) {
        setSyncMessage("Already up to date with your Telegram channel.");
        setTimeout(() => setSyncMessage(""), 4000);
        return;
      }

      const defaultFolder = section === "drive" ? currentFolderId : null;
      const folderCache = new Map<string, string>();
      const rowsToInsert = [];

      for (const item of newItems) {
        let targetFolder = defaultFolder;
        const cap = item.caption || "";
        const match = cap.match(/^(?:\/|folder:)\s*(.+)$/i);
        if (match && match[1]) {
          const segments = match[1]
            .split("/")
            .map((s) => s.trim())
            .filter(Boolean);
          if (segments.length > 0) {
            targetFolder = await ensureFolderPath(segments, null, folderCache);
          }
        }

        rowsToInsert.push({
          user_id: userId,
          folder_id: targetFolder,
          name: item.name,
          size_bytes: item.sizeBytes,
          mime_type: item.mimeType,
          telegram_channel_id: channelId,
          telegram_message_ids: [item.messageId],
        });
      }

      const { error: insertErr } = await supabase.from("files").insert(rowsToInsert);
      if (insertErr) throw new Error(insertErr.message);

      setSyncMessage(`Synced ${newItems.length} new file(s) from Telegram!`);
      setTimeout(() => setSyncMessage(""), 5000);
      await loadItems(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to sync from Telegram.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleBulkDeleteForever() {
    if (selectedItems.length === 0 || deleting) return;
    setDeleting(true);
    try {
      const folderIds = selectedItems.filter((i) => i.kind === "folder").map((i) => i.id);
      const fileIds = selectedItems.filter((i) => i.kind === "file").map((i) => i.id);
      const directFiles = files.filter((f) => fileIds.includes(f.id));
      await permanentlyDeleteFoldersAndFiles(folderIds, directFiles);
      setSelectedItems([]);
      await loadItems();
    } finally {
      setDeleting(false);
    }
  }

  async function collectFolderFiles(
    folderId: string,
    prefix: string
  ): Promise<{ path: string; file: DriveFile }[]> {
    const [{ data: subFiles }, { data: subFolders }] = await Promise.all([
      supabase
        .from("files")
        .select("*")
        .eq("user_id", userId)
        .eq("folder_id", folderId)
        .eq("is_trashed", false),
      supabase
        .from("folders")
        .select("*")
        .eq("user_id", userId)
        .eq("parent_id", folderId)
        .eq("is_trashed", false),
    ]);

    const results: { path: string; file: DriveFile }[] = (subFiles || []).map((f) => ({
      path: `${prefix}/${f.name}`,
      file: f,
    }));

    for (const sub of subFolders || []) {
      const nested = await collectFolderFiles(sub.id, `${prefix}/${sub.name}`);
      results.push(...nested);
    }
    return results;
  }

  async function downloadAsZip(
    entries: { path: string; file: DriveFile }[],
    zipName: string
  ) {
    if (entries.length === 0) {
      setError("Selected folder(s) contain no files to download.");
      return;
    }

    const taskId = `${Date.now()}-${Math.random()}`;
    setTransfers((prev) => [
      ...prev,
      { id: taskId, name: zipName, type: "download", progress: 0, status: "active" },
    ]);

    try {
      const tgClient = await createOrGetClient(userId);
      const zip = new JSZip();

      for (let i = 0; i < entries.length; i++) {
        const { path, file } = entries[i];
        const blob = await downloadFileFromChannel(
          tgClient,
          file.telegram_channel_id,
          file.telegram_message_ids,
          file.mime_type,
          (percent) => {
            const overall = ((i + percent / 100) / entries.length) * 100;
            setTransfers((prev) =>
              prev.map((t) =>
                t.id === taskId ? { ...t, progress: Math.round(overall) } : t
              )
            );
          }
        );
        zip.file(path, blob);
      }

      const zipBlob = await zip.generateAsync({ type: "blob" });
      setTransfers((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, progress: 100, status: "done" } : t))
      );

      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "ZIP download failed";
      setTransfers((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: "error", error: msg } : t))
      );
    }
  }

  async function handleDownloadFolder(folder: DriveFolder) {
    const entries = await collectFolderFiles(folder.id, folder.name);
    await downloadAsZip(entries, `${folder.name}.zip`);
  }

  async function handleBulkDownload() {
    if (selectedItems.length === 0) return;

    if (selectedItems.length === 1 && selectedItems[0].kind === "file") {
      const file = files.find((f) => f.id === selectedItems[0].id);
      if (file) await handleDownload(file, false);
      return;
    }

    if (selectedItems.length === 1 && selectedItems[0].kind === "folder") {
      const folder = folders.find((f) => f.id === selectedItems[0].id);
      if (folder) await handleDownloadFolder(folder);
      return;
    }

    const entries: { path: string; file: DriveFile }[] = [];
    for (const item of selectedItems) {
      if (item.kind === "file") {
        const f = files.find((x) => x.id === item.id);
        if (f) entries.push({ path: f.name, file: f });
      } else {
        const folder = folders.find((x) => x.id === item.id);
        if (folder) {
          const nested = await collectFolderFiles(folder.id, folder.name);
          entries.push(...nested);
        }
      }
    }
    await downloadAsZip(entries, "TeleDrive-Download.zip");
  }

  function onItemDragStart(e: React.DragEvent, kind: "folder" | "file", id: string) {
    const itemsToMove = isItemSelected(kind, id) ? selectedItems : [{ kind, id }];
    e.dataTransfer.setData("application/x-teledrive-item", JSON.stringify(itemsToMove));
    e.dataTransfer.effectAllowed = "move";
  }

  async function onFolderDrop(e: React.DragEvent, targetFolderId: string | null) {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTargetId(null);
    setIsDraggingExternal(false);

    const payload = e.dataTransfer.getData("application/x-teledrive-item");
    if (payload) {
      try {
        const items = JSON.parse(payload) as { kind: "folder" | "file"; id: string }[];
        await Promise.all(
          items.map((item) => handleMoveItem(item.kind, item.id, targetFolderId))
        );
        setSelectedItems([]);
      } catch {
        // ignore invalid payload
      }
    }
  }

  function openContextMenu(
    e: React.MouseEvent,
    kind: "folder" | "file",
    item: DriveFolder | DriveFile
  ) {
    e.preventDefault();
    e.stopPropagation();
    setBgContextMenu(null);
    if (!isItemSelected(kind, item.id)) {
      setSelectedItems([{ kind, id: item.id }]);
    }
    setContextMenu({ x: e.clientX, y: e.clientY, kind, item });
  }

  const canPreview = (mime: string, name = "") =>
    mime.startsWith("image/") ||
    mime.startsWith("video/") ||
    mime.startsWith("audio/") ||
    mime.includes("pdf") ||
    isTextFile(mime, name);

  return (
    <div
      className="flex flex-col md:flex-row h-[calc(100vh-61px)] overflow-hidden bg-slate-50 dark:bg-slate-950 relative select-none"
      onDragEnter={(e) => {
        if (section === "drive" && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setIsDraggingExternal(true);
        }
      }}
      onDragOver={(e) => {
        if (section === "drive" && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setIsDraggingExternal(true);
        }
      }}
      onDragLeave={(e) => {
        const related = e.relatedTarget as Node | null;
        if (!related || !e.currentTarget.contains(related)) {
          setIsDraggingExternal(false);
        }
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDraggingExternal(false);
        if (section === "drive") {
          if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
            await traverseDataTransferItems(e.dataTransfer.items);
          } else if (e.dataTransfer.files.length > 0) {
            await handleUploadFiles(e.dataTransfer.files);
          }
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          handleUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* External OS Drag & Drop Overlay */}
      {isDraggingExternal && (
        <div className="fixed inset-0 z-40 bg-blue-600/15 backdrop-blur-[1px] border-4 border-dashed border-blue-600 flex items-center justify-center pointer-events-none">
          <div className="bg-white dark:bg-slate-900 px-8 py-6 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 text-center">
            <Upload className="w-10 h-10 text-blue-600 mx-auto mb-2" />
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Drop files to upload to Telegram
            </p>
          </div>
        </div>
      )}

      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 backdrop-blur-[1px] md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (Fixed on desktop/tablet, slide-over drawer on mobile) */}
      <aside
        onContextMenu={(e) => e.preventDefault()}
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between shrink-0 h-full overflow-y-auto transition-transform duration-200 md:static md:translate-x-0 ${
          mobileSidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div>
          <div className="flex items-center justify-between mb-3 md:hidden">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Drive Menu
            </span>
            <button
              onClick={() => setMobileSidebarOpen(false)}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="relative mb-5" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowNewMenu((v) => !v);
              }}
              className="w-full py-3 px-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium text-sm flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Plus className="w-5 h-5 text-blue-600" />
              New
            </button>

            {showNewMenu && (
              <div className="absolute left-0 right-0 mt-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-20">
                <button
                  onClick={() => {
                    setShowNewMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-blue-600" />
                  Upload File(s)
                </button>
                <button
                  onClick={() => {
                    setShowNewMenu(false);
                    folderInputRef.current?.click();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2.5 cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-emerald-600" />
                  Upload Folder
                </button>
                <button
                  onClick={handleCreateFolder}
                  className="w-full px-4 py-2.5 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-2.5 cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-amber-500" />
                  New Folder
                </button>
              </div>
            )}
          </div>

          <nav className="space-y-1">
            <button
              onClick={() => {
                switchSection("drive");
                setMobileSidebarOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 cursor-pointer ${
                section === "drive"
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <HardDrive className="w-4 h-4" />
              My Drive
            </button>
            <button
              onClick={() => {
                switchSection("recent");
                setMobileSidebarOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 cursor-pointer ${
                section === "recent"
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Clock className="w-4 h-4" />
              Recent
            </button>
            <button
              onClick={() => {
                switchSection("starred");
                setMobileSidebarOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 cursor-pointer ${
                section === "starred"
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Star className="w-4 h-4" />
              Starred
            </button>
            <button
              onClick={() => {
                switchSection("trash");
                setMobileSidebarOpen(false);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 cursor-pointer ${
                section === "trash"
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Trash2 className="w-4 h-4" />
              Trash
            </button>
          </nav>
        </div>

        <div className="pt-4 mt-6 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div>
            <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300 mb-1">
              <span>Storage Used</span>
              <span className="font-semibold">
                {formatBytes(totalUsedBytes)}
                {storageQuotaBytes != null ? ` / ${formatBytes(storageQuotaBytes)}` : ""}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 rounded-full transition-all"
                style={{
                  width:
                    storageQuotaBytes != null && storageQuotaBytes > 0
                      ? `${Math.min(100, Math.round((totalUsedBytes / storageQuotaBytes) * 100))}%`
                      : "25%",
                }}
              />
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
              {storageQuotaBytes != null ? "Plan quota" : "Unlimited on your Telegram channel"}
            </p>
          </div>
          <button
            onClick={() => {
              setVaultInput(vaultPassword);
              setShowVaultModal(true);
            }}
            className={`w-full py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              vaultPassword
                ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            {vaultPassword ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            {vaultPassword ? "Vault Encryption: ON" : "Vault Encryption: OFF"}
          </button>
          <button
            onClick={handleSyncFromTelegram}
            disabled={syncing}
            className="w-full py-2 px-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/50 hover:bg-blue-100/70 dark:hover:bg-blue-900/50 text-xs font-medium text-blue-700 dark:text-blue-300 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync from Telegram"}
          </button>
          <button
            onClick={() => setModal({ type: "rename-channel", value: "" })}
            className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            Rename Vault Channel
          </button>
          <button
            onClick={onReconnectTelegram}
            className="w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Switch Telegram Channel
          </button>
        </div>
      </aside>

      {/* Main Content (Scrolls independently) */}
      <div
        ref={workspaceRef}
        className="flex-1 flex flex-col p-3 sm:p-6 overflow-y-auto overflow-x-hidden relative"
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-drive-item]") ||
            target.closest("button") ||
            target.closest("input")
          ) {
            return;
          }
          marqueeMovedRef.current = false;
          const additive = e.ctrlKey || e.metaKey;
          setMarquee({
            startX: e.clientX,
            startY: e.clientY,
            currentX: e.clientX,
            currentY: e.clientY,
            additive,
            baseSelected: additive ? selectedItems : [],
          });
        }}
        onClick={() => {
          if (!marqueeMovedRef.current) {
            setSelectedItems([]);
          }
        }}
        onContextMenu={(e) => {
          if (section !== "drive") return;
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-drive-item]") ||
            target.closest("button") ||
            target.closest("input")
          ) {
            return;
          }
          e.preventDefault();
          setContextMenu(null);
          setShowNewMenu(false);
          setBgContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {marquee &&
          (Math.abs(marquee.currentX - marquee.startX) > 4 ||
            Math.abs(marquee.currentY - marquee.startY) > 4) && (
            <div
              className="fixed z-40 pointer-events-none bg-blue-500/15 border border-blue-500 rounded-sm"
              style={{
                left: Math.min(marquee.startX, marquee.currentX),
                top: Math.min(marquee.startY, marquee.currentY),
                width: Math.abs(marquee.currentX - marquee.startX),
                height: Math.abs(marquee.currentY - marquee.startY),
              }}
            />
          )}
        {/* Top Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
              aria-label="Open Drive menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search in Drive..."
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 select-text"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (infoItem) {
                  setInfoItem(null);
                  return;
                }
                if (selectedItems.length > 0) {
                  const first = selectedItems[0];
                  const found =
                    first.kind === "folder"
                      ? folders.find((f) => f.id === first.id)
                      : files.find((f) => f.id === first.id);
                  if (found) setInfoItem({ kind: first.kind, item: found });
                }
              }}
              className={`p-2 rounded-lg border cursor-pointer ${
                infoItem
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300"
              }`}
              title="Details (select an item first)"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode("grid")}
              className={`p-2 rounded-lg border cursor-pointer ${
                viewMode === "grid"
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300"
              }`}
              title="Grid view"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-2 rounded-lg border cursor-pointer ${
                viewMode === "list"
                  ? "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300"
              }`}
              title="List view"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Breadcrumbs + Inline Selection Actions (zero layout shift) */}
        <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
          {section === "drive" ? (
            <div className="flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400 flex-wrap">
              {breadcrumbs.map((bc, idx) => {
                const targetKey = bc.id ?? "__root__";
                return (
                  <div key={targetKey} className="flex items-center gap-1">
                    {idx > 0 && <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                    <button
                      onClick={() => navigateBreadcrumb(idx)}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes("application/x-teledrive-item")) {
                          e.preventDefault();
                          setDragOverTargetId(targetKey);
                        }
                      }}
                      onDragLeave={() => setDragOverTargetId(null)}
                      onDrop={(e) => onFolderDrop(e, bc.id)}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        dragOverTargetId === targetKey
                          ? "bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500"
                          : "hover:bg-slate-200/60 dark:hover:bg-slate-800"
                      } ${
                        idx === breadcrumbs.length - 1
                          ? "font-semibold text-slate-900 dark:text-slate-100"
                          : ""
                      }`}
                    >
                      {bc.name}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100 capitalize">
              {section}
            </h2>
          )}

          {selectedItems.length > 0 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-slate-900 border border-blue-200 dark:border-slate-700 flex items-center gap-2 flex-wrap"
            >
              <span className="text-xs font-semibold text-blue-900 dark:text-blue-300">
                {selectedItems.length} selected
              </span>
              <button
                onClick={handleSelectAll}
                className="text-xs text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                All
              </button>
              <button
                onClick={() => setSelectedItems([])}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Clear
              </button>
              <span className="h-3.5 w-px bg-blue-200 dark:bg-slate-700" />
              {section !== "trash" ? (
                <>
                  <button
                    onClick={handleBulkDownload}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-blue-200 dark:border-slate-700 hover:bg-blue-100/60 dark:hover:bg-slate-700 text-xs font-medium text-blue-700 dark:text-blue-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  <button
                    onClick={() => handleBulkStar(true)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5 text-amber-500" />
                    Star
                  </button>
                  <button
                    onClick={() => handleBulkTrash(true)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/60 text-xs font-medium text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Trash
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => handleBulkTrash(false)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore
                  </button>
                  <button
                    onClick={handleBulkDeleteForever}
                    disabled={deleting}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-60 text-xs font-medium text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {deleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    {deleting ? "Deleting..." : "Delete Forever"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {syncMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex justify-between items-center">
            <span>{syncMessage}</span>
            <button onClick={() => setSyncMessage("")} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex justify-between items-center">
            <span>{error}</span>
            <button onClick={() => setError("")} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex-1 flex items-center justify-center py-20">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          </div>
        ) : folders.length === 0 && files.length === 0 ? (
          <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center p-12 text-center">
            <Upload className="w-10 h-10 text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {section === "trash"
                ? "Trash is empty"
                : section === "starred"
                  ? "No starred items yet"
                  : "This folder is empty"}
            </p>
            {section === "drive" && (
              <p className="text-xs text-slate-400 mt-1">
                Drag & drop files here or click <strong>+ New</strong> to upload directly to your
                Telegram channel.
              </p>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="space-y-6">
            {folders.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  Folders
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {folders.map((folder) => {
                    const isSelected = isItemSelected("folder", folder.id);
                    const isDropTarget = dragOverTargetId === folder.id;
                    return (
                      <div
                        key={folder.id}
                        data-drive-item={`folder:${folder.id}`}
                        draggable={section !== "trash"}
                        onDragStart={(e) => onItemDragStart(e, "folder", folder.id)}
                        onDragOver={(e) => {
                          if (
                            section !== "trash" &&
                            e.dataTransfer.types.includes("application/x-teledrive-item")
                          ) {
                            e.preventDefault();
                            setDragOverTargetId(folder.id);
                          }
                        }}
                        onDragLeave={() => setDragOverTargetId(null)}
                        onDrop={(e) => onFolderDrop(e, folder.id)}
                        onClick={(e) => handleSelectClick(e, "folder", folder.id)}
                        onDoubleClick={() => section !== "trash" && openFolder(folder)}
                        onContextMenu={(e) => openContextMenu(e, "folder", folder)}
                        className={`rounded-xl border p-3.5 transition flex items-center justify-between gap-2 cursor-pointer ${
                          isDropTarget
                            ? "bg-blue-50 dark:bg-blue-950/60 border-blue-500 ring-2 ring-blue-500"
                            : isSelected
                              ? "bg-blue-50/70 dark:bg-blue-950/50 border-blue-400 ring-1 ring-blue-400"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <Folder className="w-5 h-5 text-amber-500 shrink-0 fill-amber-100" />
                          <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                            {folder.name}
                          </span>
                          {folder.is_starred && (
                            <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => openContextMenu(e, "folder", folder)}
                          className="p-1 rounded-lg hover:bg-slate-200/70 text-slate-500 cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {files.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                  Files
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {files.map((file) => {
                    const isSelected = isItemSelected("file", file.id);
                    return (
                      <div
                        key={file.id}
                        data-drive-item={`file:${file.id}`}
                        draggable={section !== "trash"}
                        onDragStart={(e) => onItemDragStart(e, "file", file.id)}
                        onClick={(e) => handleSelectClick(e, "file", file.id)}
                        onDoubleClick={() => {
                          if (section !== "trash") {
                            handleDownload(file, canPreview(file.mime_type, file.name));
                          }
                        }}
                        onContextMenu={(e) => openContextMenu(e, "file", file)}
                        className={`rounded-xl border p-3.5 transition flex flex-col justify-between gap-3 cursor-pointer ${
                          isSelected
                            ? "bg-blue-50/70 dark:bg-blue-950/50 border-blue-400 ring-1 ring-blue-400"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                        }`}
                      >
                        {file.thumbnail_url && (
                          <div className="w-full h-32 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 pointer-events-none">
                            <img
                              src={file.thumbnail_url}
                              alt={file.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <div className="mt-0.5 shrink-0">{getFileIcon(file.mime_type)}</div>
                            <div className="min-w-0 flex-1">
                              <p
                                className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate"
                                title={file.name}
                              >
                                {file.name}
                              </p>
                              <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
                                <span>{formatBytes(file.size_bytes)}</span>
                                {file.is_encrypted && (
                                  <Lock className="w-3 h-3 text-emerald-600" />
                                )}
                                {file.is_starred && (
                                  <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                                )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => openContextMenu(e, "file", file)}
                            className="p-1 rounded-lg hover:bg-slate-200/70 text-slate-500 cursor-pointer shrink-0"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-xs uppercase border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {folders.map((folder) => {
                  const isDropTarget = dragOverTargetId === folder.id;
                  const isSelected = isItemSelected("folder", folder.id);
                  return (
                    <tr
                      key={folder.id}
                      data-drive-item={`folder:${folder.id}`}
                      draggable={section !== "trash"}
                      onDragStart={(e) => onItemDragStart(e, "folder", folder.id)}
                      onDragOver={(e) => {
                        if (
                          section !== "trash" &&
                          e.dataTransfer.types.includes("application/x-teledrive-item")
                        ) {
                          e.preventDefault();
                          setDragOverTargetId(folder.id);
                        }
                      }}
                      onDragLeave={() => setDragOverTargetId(null)}
                      onDrop={(e) => onFolderDrop(e, folder.id)}
                      onClick={(e) => handleSelectClick(e, "folder", folder.id)}
                      onDoubleClick={() => section !== "trash" && openFolder(folder)}
                      onContextMenu={(e) => openContextMenu(e, "folder", folder)}
                      className={`cursor-pointer ${
                        isDropTarget || isSelected
                          ? "bg-blue-50 dark:bg-blue-950/60"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-100">
                          <Folder className="w-4 h-4 text-amber-500 fill-amber-100" />
                          {folder.name}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-400">—</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={(e) => openContextMenu(e, "folder", folder)}
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {files.map((file) => {
                  const isSelected = isItemSelected("file", file.id);
                  return (
                    <tr
                      key={file.id}
                      data-drive-item={`file:${file.id}`}
                      draggable={section !== "trash"}
                      onDragStart={(e) => onItemDragStart(e, "file", file.id)}
                      onClick={(e) => handleSelectClick(e, "file", file.id)}
                      onDoubleClick={() => {
                        if (section !== "trash") {
                          handleDownload(file, canPreview(file.mime_type, file.name));
                        }
                      }}
                      onContextMenu={(e) => openContextMenu(e, "file", file)}
                      className={`cursor-pointer ${
                        isSelected
                          ? "bg-blue-50 dark:bg-blue-950/60"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      }`}
                    >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 font-medium text-slate-800 dark:text-slate-100">
                        {getFileIcon(file.mime_type)}
                        {file.name}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                      {formatBytes(file.size_bytes)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={(e) => openContextMenu(e, "file", file)}
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

        {/* Empty Folder Area Right-Click Context Menu (Google Drive style) */}
      {bgContextMenu && (
        <div
          style={{
            top: Math.min(bgContextMenu.y, window.innerHeight - 200),
            left: Math.min(bgContextMenu.x, window.innerWidth - 200),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-sm text-slate-700 dark:text-slate-200"
        >
          <button
            onClick={() => {
              setBgContextMenu(null);
              handleCreateFolder();
            }}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4 text-amber-500" />
            New Folder
          </button>
          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <button
            onClick={() => {
              setBgContextMenu(null);
              fileInputRef.current?.click();
            }}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-blue-600" />
            Upload File(s)
          </button>
          <button
            onClick={() => {
              setBgContextMenu(null);
              folderInputRef.current?.click();
            }}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4 text-emerald-600" />
            Upload Folder
          </button>
          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <button
            onClick={() => {
              setBgContextMenu(null);
              handleSyncFromTelegram();
            }}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-blue-500" />
            Sync from Telegram
          </button>
        </div>
      )}

      {/* Right-Click / 3-Dots Context Menu */}
      {contextMenu && (
        <div
          style={{
            top: Math.min(contextMenu.y, window.innerHeight - 240),
            left: Math.min(contextMenu.x, window.innerWidth - 200),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-sm text-slate-700 dark:text-slate-200"
        >
          {section !== "trash" ? (
            <>
              {contextMenu.kind === "folder" ? (
                <>
                  <button
                    onClick={() => {
                      openFolder(contextMenu.item as DriveFolder);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-amber-500" />
                    Open
                  </button>
                  <button
                    onClick={() => {
                      handleDownloadFolder(contextMenu.item as DriveFolder);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-blue-600" />
                    Download (.zip)
                  </button>
                </>
              ) : (
                <>
                  {canPreview((contextMenu.item as DriveFile).mime_type, contextMenu.item.name) && (
                    <button
                      onClick={() => {
                        handleDownload(contextMenu.item as DriveFile, true);
                        setContextMenu(null);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-slate-500" />
                      Preview
                    </button>
                  )}
                  <button
                    onClick={() => {
                      handleDownload(contextMenu.item as DriveFile, false);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-blue-600" />
                    Download
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  handleStarToggle(contextMenu.kind, contextMenu.item);
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <Star className="w-4 h-4 text-amber-500" />
                {contextMenu.item.is_starred ? "Remove from Starred" : "Add to Starred"}
              </button>
              <button
                onClick={() => {
                  setInfoItem({ kind: contextMenu.kind, item: contextMenu.item });
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <Info className="w-4 h-4 text-slate-500" />
                Details
              </button>
              <button
                onClick={() => {
                  handleRename(
                    contextMenu.kind === "folder" ? "folders" : "files",
                    contextMenu.item.id,
                    contextMenu.item.name
                  );
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-slate-500" />
                Rename
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                onClick={() => {
                  handleTrashToggle(
                    contextMenu.kind === "folder" ? "folders" : "files",
                    contextMenu.item.id,
                    true
                  );
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-amber-50 text-amber-700 flex items-center gap-2.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Move to Trash
              </button>
              <button
                onClick={() => {
                  if (contextMenu.kind === "folder") {
                    handleDeleteForeverFolder(contextMenu.item as DriveFolder);
                  } else {
                    handleDeleteForeverFile(contextMenu.item as DriveFile);
                  }
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-red-50 text-red-600 flex items-center gap-2.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete Forever
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  handleTrashToggle(
                    contextMenu.kind === "folder" ? "folders" : "files",
                    contextMenu.item.id,
                    false
                  );
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-emerald-50 text-emerald-700 flex items-center gap-2.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Restore
              </button>
              <button
                onClick={() => {
                  if (contextMenu.kind === "folder") {
                    handleDeleteForeverFolder(contextMenu.item as DriveFolder);
                  } else {
                    handleDeleteForeverFile(contextMenu.item as DriveFile);
                  }
                  setContextMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-red-50 text-red-600 flex items-center gap-2.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete Forever
              </button>
            </>
          )}
        </div>
      )}

      {/* Floating Upload / Download Progress Toast */}
      {transfers.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 w-80 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-900 text-white text-xs font-medium flex items-center justify-between">
            <span>Transfers ({transfers.length})</span>
            <div className="flex items-center gap-2">
              {transfers.some((t) => t.status === "active" && t.type === "upload") && (
                <button
                  onClick={() => {
                    cancelAllUploadsRef.current = true;
                  }}
                  className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-[11px] text-white cursor-pointer"
                >
                  Stop All
                </button>
              )}
              <button
                onClick={() => {
                  cancelAllUploadsRef.current = true;
                  setTransfers([]);
                  setUploadBatch(null);
                }}
                className="text-slate-300 hover:text-white cursor-pointer"
                title="Close & stop active uploads"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {uploadBatch && (
            <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950/60 border-b border-blue-100 dark:border-blue-900 text-[11px] text-blue-900 dark:text-blue-200 space-y-1">
              <div className="flex justify-between font-medium">
                <span>
                  {uploadBatch.completedFiles >= uploadBatch.totalFiles
                    ? `Uploaded ${uploadBatch.completedFiles} of ${uploadBatch.totalFiles} files`
                    : `Uploading ${uploadBatch.completedFiles} of ${uploadBatch.totalFiles} files`}
                </span>
                {uploadBatch.completedFiles < uploadBatch.totalFiles && (() => {
                  const uploadedSoFar =
                    uploadBatch.completedBytes + uploadBatch.currentFileBytes;
                  const elapsedSec = (Date.now() - uploadBatch.startTime) / 1000;
                  const speed = elapsedSec > 0.5 ? uploadedSoFar / elapsedSec : 0;
                  const remainingBytes = Math.max(0, uploadBatch.totalBytes - uploadedSoFar);
                  const etaSec = speed > 0 ? remainingBytes / speed : 0;
                  return (
                    <span className="text-blue-700">
                      {speed > 0 ? `${formatSpeed(speed)} • ` : ""}
                      {formatEta(etaSec)}
                    </span>
                  );
                })()}
              </div>
              <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{
                    width: `${
                      uploadBatch.totalBytes > 0
                        ? Math.min(
                            100,
                            Math.round(
                              ((uploadBatch.completedBytes + uploadBatch.currentFileBytes) /
                                uploadBatch.totalBytes) *
                                100
                            )
                          )
                        : Math.round(
                            (uploadBatch.completedFiles / Math.max(1, uploadBatch.totalFiles)) *
                              100
                          )
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {transfers.map((t) => (
              <div key={t.id} className="p-3 text-xs">
                <div className="flex justify-between items-center mb-1 gap-2">
                  <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                    {t.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-slate-500 dark:text-slate-400">
                      {t.status === "error"
                        ? t.error === "Upload cancelled"
                          ? "Stopped"
                          : "Failed"
                        : t.status === "done"
                          ? "Done"
                          : `${t.progress}%`}
                    </span>
                    {t.status === "active" && t.type === "upload" && (
                      <button
                        onClick={() => {
                          cancelledTasksRef.current.add(t.id);
                        }}
                        className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 text-[10px] font-medium cursor-pointer"
                        title="Stop this upload"
                      >
                        Stop
                      </button>
                    )}
                    {t.status === "error" && t.retryPayload && (
                      <button
                        onClick={() => {
                          const payload = t.retryPayload!;
                          setTransfers((prev) => prev.filter((x) => x.id !== t.id));
                          uploadEntriesWithPaths([payload]);
                        }}
                        className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400 text-[10px] font-medium cursor-pointer"
                        title="Retry upload"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      t.status === "error"
                        ? "bg-red-500"
                        : t.status === "done"
                          ? "bg-emerald-500"
                          : "bg-blue-600"
                    }`}
                    style={{ width: `${t.progress}%` }}
                  />
                </div>
                {t.error && <p className="text-red-600 mt-1">{t.error}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom Input / Confirm Modal */}
      {modal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {modal.type === "confirm-delete" ? (
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Delete permanently?
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {modal.kind === "file"
                    ? `"${modal.item.name}" will be permanently removed from TeleDrive and your Telegram channel.`
                    : `Folder "${modal.item.name}" will be permanently deleted.`}
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={confirmPermanentDelete}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-sm font-medium text-white inline-flex items-center gap-2 cursor-pointer"
                  >
                    {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                    {deleting ? "Deleting..." : "Delete Forever"}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitModal} className="space-y-4">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {modal.type === "new-folder"
                    ? "New Folder"
                    : modal.type === "rename-channel"
                      ? "Rename Vault Channel"
                      : "Rename"}
                </h3>
                <input
                  type="text"
                  autoFocus
                  required
                  value={modal.value}
                  onChange={(e) => setModal({ ...modal, value: e.target.value })}
                  placeholder={
                    modal.type === "new-folder"
                      ? "Untitled folder"
                      : modal.type === "rename-channel"
                        ? "e.g. My Private Cloud Vault"
                        : "Enter new name"
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 select-text"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white cursor-pointer"
                  >
                    {modal.type === "new-folder" ? "Create" : "Save"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Google Drive–Style Lightbox Preview Modal */}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-sm flex flex-col text-white"
          onClick={() => {
            if (preview.url) URL.revokeObjectURL(preview.url);
            setPreview(null);
          }}
        >
          {/* Top Bar */}
          <div
            className="h-14 px-4 flex items-center justify-between border-b border-white/10 bg-slate-950/60 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              {getFileIcon(preview.file.mime_type)}
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{preview.file.name}</p>
                <p className="text-[11px] text-slate-400">
                  {formatBytes(preview.file.size_bytes)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {preview.file.mime_type.startsWith("image/") && (
                <>
                  <button
                    onClick={() =>
                      setPreview((p) =>
                        p
                          ? {
                              ...p,
                              zoom: Math.max(0.25, Number((p.zoom - 0.25).toFixed(2))),
                              ...(p.zoom - 0.25 <= 1 ? { panX: 0, panY: 0 } : {}),
                            }
                          : null
                      )
                    }
                    className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      setPreview((p) => (p ? { ...p, zoom: 1, panX: 0, panY: 0 } : null))
                    }
                    className="text-xs text-slate-300 hover:text-white w-12 text-center cursor-pointer"
                    title="Reset zoom to Fit"
                  >
                    {Math.round(preview.zoom * 100)}%
                  </button>
                  <button
                    onClick={() =>
                      setPreview((p) =>
                        p ? { ...p, zoom: Math.min(5, Number((p.zoom + 0.25).toFixed(2))) } : null
                      )
                    }
                    className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      setPreview((p) =>
                        p ? { ...p, rotation: (p.rotation + 90) % 360 } : null
                      )
                    }
                    className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
                    title="Rotate 90°"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <span className="h-5 w-px bg-white/15 mx-1" />
                </>
              )}

              <button
                onClick={() => handleStarToggle("file", preview.file)}
                className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
                title={preview.file.is_starred ? "Remove from Starred" : "Add to Starred"}
              >
                <Star
                  className={`w-4 h-4 ${
                    preview.file.is_starred ? "text-amber-400 fill-amber-400" : ""
                  }`}
                />
              </button>
              <button
                onClick={() => handleDownload(preview.file, false)}
                className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer"
                title="Download"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  handleTrashToggle("files", preview.file.id, true);
                  if (preview.url) URL.revokeObjectURL(preview.url);
                  setPreview(null);
                }}
                className="p-2 rounded-lg hover:bg-red-500/20 text-red-400 cursor-pointer"
                title="Move to Trash"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  if (preview.url) URL.revokeObjectURL(preview.url);
                  setPreview(null);
                }}
                className="p-2 rounded-lg hover:bg-white/10 text-slate-200 cursor-pointer ml-1"
                title="Close (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Center Canvas + Prev/Next Buttons */}
          <div className="flex-1 relative flex items-center justify-center overflow-hidden p-6">
            {files.filter((f) => canPreview(f.mime_type, f.name)).length > 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigatePreview(-1);
                }}
                className="absolute left-4 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
                title="Previous (←)"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <div
              ref={previewContainerRef}
              className="w-full h-full flex items-center justify-center overflow-hidden touch-none"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => {
                if (preview.zoom <= 1 || !preview.file.mime_type.startsWith("image/")) return;
                previewDragRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origPanX: preview.panX,
                  origPanY: preview.panY,
                };
              }}
              onMouseMove={(e) => {
                if (!previewDragRef.current) return;
                const dx = e.clientX - previewDragRef.current.startX;
                const dy = e.clientY - previewDragRef.current.startY;
                setPreview((p) =>
                  p
                    ? {
                        ...p,
                        panX: previewDragRef.current!.origPanX + dx,
                        panY: previewDragRef.current!.origPanY + dy,
                      }
                    : null
                );
              }}
              onMouseUp={() => {
                previewDragRef.current = null;
              }}
              onMouseLeave={() => {
                previewDragRef.current = null;
              }}
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  previewPinchDistRef.current = Math.hypot(dx, dy);
                }
              }}
              onTouchMove={(e) => {
                if (
                  e.touches.length === 2 &&
                  previewPinchDistRef.current !== null &&
                  preview.file.mime_type.startsWith("image/")
                ) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  const dist = Math.hypot(dx, dy);
                  const ratio = dist / previewPinchDistRef.current;
                  previewPinchDistRef.current = dist;
                  setPreview((p) => {
                    if (!p) return null;
                    const nextZoom = Math.min(5, Math.max(0.25, Number((p.zoom * ratio).toFixed(2))));
                    return {
                      ...p,
                      zoom: nextZoom,
                      ...(nextZoom <= 1 ? { panX: 0, panY: 0 } : {}),
                    };
                  });
                }
              }}
              onTouchEnd={() => {
                previewPinchDistRef.current = null;
              }}
            >
              {preview.loading || (!preview.url && preview.textContent == null) ? (
                <div className="flex flex-col items-center gap-3 text-slate-300">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
                  <span className="text-xs">Loading from your Telegram channel...</span>
                </div>
              ) : preview.textContent != null ? (
                <pre className="w-[85vw] h-[82vh] bg-slate-900 text-slate-100 border border-white/10 rounded-xl p-6 overflow-auto text-xs font-mono leading-relaxed select-text">
                  {preview.textContent}
                </pre>
              ) : preview.file.mime_type.startsWith("audio/") && preview.url ? (
                <div className="bg-slate-900 border border-white/10 rounded-2xl p-8 w-full max-w-md text-center space-y-4">
                  <FileAudio className="w-12 h-12 text-amber-400 mx-auto" />
                  <p className="text-sm font-medium truncate">{preview.file.name}</p>
                  <audio src={preview.url} controls autoPlay className="w-full" />
                </div>
              ) : preview.file.mime_type.startsWith("image/") && preview.url ? (
                <img
                  src={preview.url}
                  alt={preview.file.name}
                  draggable={false}
                  style={{
                    transform: `translate(${preview.panX}px, ${preview.panY}px) scale(${preview.zoom}) rotate(${preview.rotation}deg)`,
                  }}
                  className={`max-h-[85vh] max-w-[90vw] object-contain transition-transform duration-75 select-none ${
                    preview.zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""
                  }`}
                />
              ) : preview.file.mime_type.startsWith("video/") && preview.url ? (
                <video
                  src={preview.url}
                  controls
                  autoPlay
                  className="max-h-[82vh] max-w-[85vw] rounded-xl shadow-2xl"
                />
              ) : (
                <iframe
                  src={preview.url || ""}
                  className="w-[85vw] h-[82vh] bg-white rounded-xl shadow-2xl"
                />
              )}
            </div>

            {files.filter((f) => canPreview(f.mime_type, f.name)).length > 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigatePreview(1);
                }}
                className="absolute right-4 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer"
                title="Next (→)"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Right-Hand Info Drawer */}
      {infoItem && (
        <aside
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-y-0 right-0 z-40 w-full sm:w-80 md:static bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between shrink-0 overflow-y-auto shadow-2xl md:shadow-none"
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Info className="w-4 h-4 text-blue-600" />
                Details
              </h3>
              <button
                onClick={() => setInfoItem(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col items-center text-center gap-2">
              {infoItem.kind === "folder" ? (
                <Folder className="w-12 h-12 text-amber-500 fill-amber-100" />
              ) : (infoItem.item as DriveFile).thumbnail_url ? (
                <img
                  src={(infoItem.item as DriveFile).thumbnail_url!}
                  alt={infoItem.item.name}
                  className="w-full h-36 object-cover rounded-lg"
                />
              ) : (
                getFileIcon((infoItem.item as DriveFile).mime_type)
              )}
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 break-all">
                {infoItem.item.name}
              </p>
            </div>

            <dl className="space-y-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Type</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">
                  {infoItem.kind === "folder"
                    ? "Folder"
                    : (infoItem.item as DriveFile).mime_type}
                </dd>
              </div>
              {infoItem.kind === "file" && (
                <>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Size</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      {formatBytes((infoItem.item as DriveFile).size_bytes)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Encryption</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      {(infoItem.item as DriveFile).is_encrypted ? "AES-256-GCM" : "Telegram Cloud"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Telegram Msg IDs</dt>
                    <dd className="font-mono text-slate-700 dark:text-slate-300">
                      {(infoItem.item as DriveFile).telegram_message_ids?.join(", ")}
                    </dd>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <dt className="text-slate-500">Created</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">
                  {new Date(infoItem.item.created_at).toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>

          {infoItem.kind === "file" && (
            <button
              onClick={() => handleDownload(infoItem.item as DriveFile, false)}
              className="mt-6 w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download File
            </button>
          )}
        </aside>
      )}

      {/* Vault Encryption Password Modal */}
      {showVaultModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowVaultModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-emerald-600" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Zero-Knowledge Vault Password
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When set, files are encrypted in your browser (AES-256-GCM) before uploading to Telegram. Keep this password safe—it is never stored on our servers.
            </p>
            <input
              type="password"
              value={vaultInput}
              onChange={(e) => setVaultInput(e.target.value)}
              placeholder="Enter Vault Password (leave empty to turn off)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 select-text"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVaultModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setVaultPassword(vaultInput);
                  setShowVaultModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-medium text-white cursor-pointer"
              >
                Save Vault Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
