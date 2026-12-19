import { InlineSvg, icon, type AppIconProps, type AppIconType } from "./app-icon-base";
import {
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  ExpenseList,
  House,
  Loader2,
  LoaderCircle,
  PieChart,
  Plus,
  RefreshCw,
  Settings,
  SVG_ADD,
  SVG_COLUM_UP,
  SVG_CRITICAL,
  SVG_EXPAND_LEFT,
  SVG_EXPAND_RIGHT,
  SVG_HOME,
  SVG_LOAD_CIRCLE,
  SVG_PIE_CHART,
  SVG_REFRESH,
  SVG_SETTING_LINE,
  SVG_WALLET,
  TriangleAlert,
  Wallet,
} from "./app-icon-shell";

import {
  Activity,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Download,
  Ellipsis,
  FileSpreadsheet,
  Mail,
  Pencil,
  RotateCcw,
  Search,
  SVG_ARHIVE,
  SVG_ARHIVE_EXPORT,
  SVG_CHECK_FILL,
  SVG_CHECK_RING,
  SVG_CLOSE_ROUND,
  SVG_DOWNLOAD,
  SVG_E_MAIL,
  SVG_EDIT,
  SVG_MEATBALLS_MENU,
  SVG_SEARCH,
  SVG_STAT,
  SVG_TABLE,
  SVG_TRASH,
  SVG_UNDO_ARROW,
  Trash2,
  Undo2,
  X,
} from "./app-icon-ui";

export {
  Activity,
  Archive,
  ArchiveRestore,
  ChartNoAxesColumn,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  ExpenseList,
  FileSpreadsheet,
  House,
  Loader2,
  LoaderCircle,
  Mail,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  TriangleAlert,
  Undo2,
  Wallet,
  X,
  type AppIconProps,
  type AppIconType,
};

export const APP_ICON_KEYS = ["pets","charity","betting","petty-cash","tournament-prize","add","arhive","arhive-export","arrow-down","arrow-left","arrow-right","arrow-top","back","bag","basket","bed","calendar","candlestick","chart","chat-smile","check-fill","check-ring","chield-check","close-round","colum-up","credit-card","critical","desktop","download","drink","e-mail","edit","expand-down","expand-left","expand-right","favorite","filter","flash","gamepad","gift","group","home","horizontal-switch","key","knife","lamp","layers","line-up","load-circle","meatballs-menu","menu","mobile","money","mortarboard","notebook","oil","package-car","paper","pie-chart","pipette","pizza","refresh","refund-back","road","search","send","setting-alt-line","setting-line","shop","sign-out","sparkle","star","star-fill","stat","stethoscope","suitcase","table","target","tie","tooth","trash","trophy","user","video","wallet","wallet-alt","water","widget","wifi"] as const;
export type AppIconKey = typeof APP_ICON_KEYS[number];

/*
 * Inlined Lets Icons SVG bodies (all viewBox 0 0 24 24, currentColor).
 *
 * Previously each icon rendered a <span> with CSS mask-image pointing to
 * /icons/lets-icons/<name>.svg, which triggered 15 to 30 separate HTTP requests
 * and visible mask paint flicker on cold loads. Inlining renders every icon in
 * SSR HTML on frame 1 with zero network requests.
 *
 * Keeping each SVG body as an independent module-level constant lets bundlers
 * tree-shake the full registry out of client routes that only import named
 * navigation or form icons.
 */
const SVG_PETS = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><ellipse cx=\"5\" cy=\"9\" rx=\"2\" ry=\"2.5\"/><ellipse cx=\"10\" cy=\"5.5\" rx=\"2\" ry=\"2.5\"/><ellipse cx=\"16\" cy=\"6\" rx=\"2\" ry=\"2.5\"/><ellipse cx=\"20\" cy=\"11\" rx=\"1.5\" ry=\"2\"/><path d=\"M12 11c-2.1 0-2.8 2.2-4.2 3.6C6.6 15.8 6 16.6 6 18c0 1.7 1.3 3 3 3 1.2 0 2-.7 3-.7s1.8.7 3 .7c1.7 0 3-1.3 3-3 0-1.4-.6-2.2-1.8-3.4C14.8 13.2 14.1 11 12 11Z\"/></g>";
const SVG_CHARITY = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 12 7.8 8a3 3 0 0 1 4.2-4.3A3 3 0 0 1 16.2 8L12 12Z\"/><path d=\"m3 15 3-2h4a2 2 0 0 1 0 4H8m4 0 6-3a2 2 0 0 1 2 3l-6 4H8l-5-3\"/></g>";
const SVG_BETTING = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01\"/></g>";
const SVG_PETTY_CASH = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a3 3 0 0 1-3-3V7m1-1h13\"/><path d=\"M21 13h-4a2 2 0 0 0 0 4h4\"/></g>";
const SVG_TOURNAMENT_PRIZE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3v-1a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1H8Z\"/></g>";
const SVG_ARROW_DOWN = "<path fill=\"currentColor\" d=\"m12 20l-.707.707l.707.707l.707-.707zm1-15a1 1 0 1 0-2 0zm-7.707 9.707l6 6l1.414-1.414l-6-6zm7.414 6l6-6l-1.414-1.414l-6 6zM13 20V5h-2v15z\"/>";
const SVG_ARROW_LEFT = "<path fill=\"currentColor\" d=\"m4 12l-.707-.707l-.707.707l.707.707zm15 1a1 1 0 1 0 0-2zM9.293 5.293l-6 6l1.414 1.414l6-6zm-6 7.414l6 6l1.414-1.414l-6-6zM4 13h15v-2H4z\"/>";
const SVG_ARROW_RIGHT = "<path fill=\"currentColor\" d=\"m20 12l.707-.707l.707.707l-.707.707zM5 13a1 1 0 1 1 0-2zm9.707-7.707l6 6l-1.414 1.414l-6-6zm6 7.414l-6 6l-1.414-1.414l6-6zM20 13H5v-2h15z\"/>";
const SVG_ARROW_TOP = "<path fill=\"currentColor\" d=\"m12 4l-.707-.707l.707-.707l.707.707zm1 15a1 1 0 1 1-2 0zM5.293 9.293l6-6l1.414 1.414l-6 6zm7.414-6l6 6l-1.414 1.414l-6-6zM13 4v15h-2V4z\"/>";
const SVG_BACK = "<path fill=\"currentColor\" d=\"m4 10l-.707.707L2.586 10l.707-.707zm17 8a1 1 0 1 1-2 0zM8.293 15.707l-5-5l1.414-1.414l5 5zm-5-6.414l5-5l1.414 1.414l-5 5zM4 9h10v2H4zm17 7v2h-2v-2zm-7-7a7 7 0 0 1 7 7h-2a5 5 0 0 0-5-5z\"/>";
const SVG_BAG = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path stroke-linecap=\"round\" d=\"M8 8V7a4 4 0 1 1 8 0v1m-1 6v-2m-6 2v-2\"/><path d=\"M4 12c0-1.886 0-2.828.586-3.414S6.114 8 8 8h8c1.886 0 2.828 0 3.414.586S20 10.114 20 12v1c0 3.771 0 5.657-1.172 6.828S15.771 21 12 21s-5.657 0-6.828-1.172S4 16.771 4 13z\"/></g>";
const SVG_BASKET = "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M12 5V3m-2 13l-.5-3m4.5 3l.5-3M2 9h20c-1.267 0-1.9 0-2.384.3a2 2 0 0 0-.431.36c-.382.422-.495 1.045-.722 2.292l-.866 4.763c-.285 1.57-.428 2.356-.985 2.82c-.556.465-1.354.465-2.95.465h-3.324c-1.596 0-2.394 0-2.95-.465c-.557-.464-.7-1.25-.985-2.82l-.866-4.763c-.227-1.247-.34-1.87-.722-2.292a2 2 0 0 0-.431-.36C3.9 9 3.267 9 2 9Z\"/>";
const SVG_BED = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"M21 18V8.5A1.5 1.5 0 0 0 19.5 7h-4A1.5 1.5 0 0 0 14 8.5V18m-4 0v-6H4a1 1 0 0 0-1 1v5\"/><path d=\"M4 12h17v2H3v-1a1 1 0 0 1 1-1\"/></g>";
const SVG_CALENDAR = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><rect width=\"18\" height=\"15\" x=\"3\" y=\"6\" rx=\"2\"/><path stroke-linecap=\"round\" d=\"M4 11h16M9 16h6M8 3v4m8-4v4\"/></g>";
const SVG_CANDLESTICK = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M7 3v4m0 10v4M17 3v8m0 6v4\"/><rect x=\"4\" y=\"7\" width=\"6\" height=\"10\" rx=\"1\"/><rect x=\"14\" y=\"11\" width=\"6\" height=\"6\" rx=\"1\"/></g>";
const SVG_CHART = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M8 10v6m4-4v4m4-8v8\"/><rect width=\"18\" height=\"16\" x=\"3\" y=\"4\" rx=\"2\"/></g>";
const SVG_CHAT_SMILE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 11.5a9 9 0 0 1-9 9 10 10 0 0 1-4-.9L3 21l1.4-4.6a9 9 0 1 1 16.6-4.9Z\"/><path d=\"M8 10h.01M16 10h.01M8 14a5 5 0 0 0 8 0\"/></g>";
const SVG_CHIELD_CHECK = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"m12.394 4.169l5.914 2.535a1 1 0 0 1 .599 1.043l-.613 4.904a6 6 0 0 1-2.113 3.865l-3.54 2.95a1 1 0 0 1-1.281 0l-3.541-2.95a6 6 0 0 1-2.113-3.865l-.613-4.904a1 1 0 0 1 .599-1.043l5.914-2.535a1 1 0 0 1 .788 0Z\"/><path d=\"m9 12l2.569 2.569a.5.5 0 0 0 .77-.077L16 9\"/></g>";
const SVG_CREDIT_CARD = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><rect width=\"18\" height=\"13\" x=\"3\" y=\"6\" rx=\"2\"/><path stroke-linecap=\"round\" d=\"M7 15h.01M4 11h17\"/></g>";
const SVG_DESKTOP = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M4 8c0-1.5 0-2.25.44-2.69S5.63 5 7 5h10c1.37 0 2.12 0 2.56.31S20 6.5 20 8v8H4z\"/><path d=\"M3 17.667c0-.369.298-.667.667-.667h16.666c.369 0 .667.299.667.667c0 .736-.597 1.333-1.333 1.333H4.333A1.333 1.333 0 0 1 3 17.667Z\"/></g>";
const SVG_DRINK = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M9 21h6m-3 0v-5\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M6 9.3c0-.25 0-.37.024-.47a1 1 0 0 1 .7-.7C6.83 8.1 6.95 8.1 7.2 8.1h9.6c.25 0 .37 0 .47.024a1 1 0 0 1 .7.7c.024.1.024.22.024.47V10c0 .8 0 1.2-.045 1.54a5 5 0 0 1-4.41 4.41C13.2 16 12.8 16 12 16s-1.2 0-1.54-.045a5 5 0 0 1-4.41-4.41C6 11.2 6 10.8 6 10z\"/><path fill=\"currentColor\" d=\"M11.039 11.725a1 1 0 1 0 1.922.55zm2.691-5.782l.962.275zm1.18-1.307l-.37-.929zm-.825.44l.742.67zm-1.124 7.199l1.731-6.057l-1.923-.55l-1.73 6.057zm2.321-6.71l4.09-1.637l-.743-1.856l-4.09 1.635zm-.59.653c.07-.248.107-.373.14-.46c.027-.07.028-.048-.005-.012l-1.485-1.34c-.347.385-.468.894-.573 1.262zm-.153-2.51c-.356.142-.85.313-1.197.698l1.485 1.34c-.033.037-.054.039.012.005c.083-.042.204-.091.443-.187z\"/></g>";
const SVG_EXPAND_DOWN = "<path fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" d=\"m18 9l-6 6l-6-6\"/>";
const SVG_FAVORITE = "<path fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" d=\"m4.45 13.908l6.953 6.531c.24.225.36.338.5.366a.5.5 0 0 0 .193 0c.142-.028.261-.14.5-.366l6.953-6.53a5.203 5.203 0 0 0 .549-6.983l-.31-.399c-1.968-2.536-5.918-2.111-7.301.787a.54.54 0 0 1-.974 0C10.13 4.416 6.18 3.99 4.212 6.527l-.31.4a5.203 5.203 0 0 0 .549 6.981Z\"/>";
const SVG_FILTER = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\"><path d=\"M5 12V4m14 16v-3M5 20v-4m14-3V4m-7 3V4m0 16v-9\"/><circle cx=\"5\" cy=\"14\" r=\"2\"/><circle cx=\"12\" cy=\"9\" r=\"2\"/><circle cx=\"19\" cy=\"15\" r=\"2\"/></g>";
const SVG_FLASH = "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M19 19H5m2 0l.836-6.686A1.5 1.5 0 0 1 9.324 11h5.352a1.5 1.5 0 0 1 1.488 1.314L17 19M12 4v3m8.5 2L18 10M3.5 9L6 10m11.5-4.5l-1.5 2m-9.5-2l1.5 2m4 6.5h1.5\"/>";
const SVG_GAMEPAD = "<g fill=\"none\"><rect width=\"2\" height=\"2\" x=\"13\" y=\"14\" fill=\"currentColor\" rx=\"1\"/><rect width=\"2\" height=\"6\" x=\"7\" y=\"11\" fill=\"currentColor\" rx=\"1\"/><rect width=\"2\" height=\"6\" x=\"11\" y=\"13\" fill=\"currentColor\" rx=\"1\" transform=\"rotate(90 11 13)\"/><rect width=\"2\" height=\"2\" x=\"16\" y=\"12\" fill=\"currentColor\" rx=\"1\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M14 8c0-.417 0-.625-.034-.809a2 2 0 0 0-1.13-1.446c-.17-.078-.372-.129-.776-.23L12 5.5c-.461-.115-.692-.173-.883-.267a2 2 0 0 1-1.072-1.373C10 3.652 10 3.414 10 2.938V2\"/><path stroke=\"currentColor\" stroke-width=\"2\" d=\"M3 14c0-2.559 0-3.838.62-4.72q.241-.341.554-.604C4.982 8 6.154 8 8.5 8h7c2.346 0 3.518 0 4.326.676c.208.174.395.378.554.604c.62.882.62 2.161.62 4.72s0 3.838-.62 4.72a3.2 3.2 0 0 1-.554.604C19.018 20 17.846 20 15.5 20h-7c-2.346 0-3.518 0-4.326-.676a3.2 3.2 0 0 1-.554-.604C3 17.838 3 16.559 3 14Z\"/></g>";
const SVG_GIFT = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M3 10c0-.943 0-1.414.293-1.707S4.057 8 5 8h14c.943 0 1.414 0 1.707.293S21 9.057 21 10v1.5c0 .466 0 .699-.076.883a1 1 0 0 1-.541.54c-.184.077-.417.077-.883.077s-.699 0-.883.076a1 1 0 0 0-.54.541c-.077.184-.077.417-.077.883V18c0 .943 0 1.414-.293 1.707S16.943 20 16 20H8c-.943 0-1.414 0-1.707-.293S6 18.943 6 18v-3.5c0-.466 0-.699-.076-.883a1 1 0 0 0-.541-.54C5.199 13 4.966 13 4.5 13s-.699 0-.883-.076a1 1 0 0 1-.54-.541C3 12.199 3 11.966 3 11.5z\"/><path stroke-linecap=\"round\" d=\"M5 13h14m-7-6v13m0-13l-.879-.879a9.7 9.7 0 0 0-3.796-2.346A1.766 1.766 0 0 0 5 5.45v.182c0 .817.523 1.542 1.297 1.8L8 8m4-1l.879-.879a9.7 9.7 0 0 1 3.796-2.346A1.766 1.766 0 0 1 19 5.45v.182c0 .817-.523 1.542-1.297 1.8L16 8\"/></g>";
const SVG_GROUP = "<g fill=\"none\"><circle cx=\"12\" cy=\"8\" r=\"3\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"/><path stroke=\"currentColor\" stroke-width=\"2\" d=\"M15.268 8a2 2 0 1 1 3.464 2a2 2 0 0 1-3.464-2Zm-10 0a2 2 0 1 1 3.464 2a2 2 0 0 1-3.464-2Z\"/><path fill=\"currentColor\" d=\"m16.882 18l-.98.197l.16.803h.82zm3.838-1.096l.943-.334zm-5.94-2.193l-.604-.797l-1.157.879l1.234.767zM19.868 17h-2.985v2h2.985zm-.09.238a.2.2 0 0 1-.005-.103a.2.2 0 0 1 .043-.097c.032-.04.059-.038.052-.038v2c1.146 0 2.274-1.08 1.796-2.43zM17 15c1.642 0 2.403 1.181 2.778 2.238l1.885-.668C21.198 15.259 19.948 13 17 13zm-1.614.507C15.77 15.215 16.282 15 17 15v-2c-1.162 0-2.097.362-2.824.914zm-1.133.053c1.039.646 1.474 1.772 1.648 2.637l1.96-.394c-.217-1.083-.824-2.867-2.552-3.942zm-5.033-.85l.527.85l1.234-.767l-1.157-.879zm-5.94 2.194l.942.334zM7.118 18v1h.819l.162-.803zM7 15c.718 0 1.23.215 1.614.507l1.21-1.593C9.097 13.362 8.162 13 7 13zm-2.778 2.238C4.597 16.181 5.358 15 7 15v-2c-2.948 0-4.198 2.259-4.663 3.57zM4.132 17c-.006 0 .02-.002.053.038a.2.2 0 0 1 .042.097a.2.2 0 0 1-.005.103l-1.885-.668C1.86 17.92 2.987 19 4.133 19zm2.986 0H4.133v2h2.985zm.98 1.197c.175-.865.61-1.991 1.65-2.637l-1.058-1.7c-1.728 1.075-2.335 2.86-2.553 3.942z\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M12 14c3.572 0 4.592 2.551 4.883 4.009c.109.541-.33.991-.883.991H8c-.552 0-.992-.45-.883-.991C7.408 16.55 8.428 14 12 14Z\"/></g>";
const SVG_HORIZONTAL_SWITCH = "<path fill=\"currentColor\" d=\"m4 8l-.707-.707L2.586 8l.707.707L4 8Zm15 2a1 1 0 1 0 2 0h-2ZM7.293 3.293l-4 4l1.414 1.414l4-4l-1.414-1.414Zm-4 5.414l4 4l1.414-1.414l-4-4l-1.414 1.414ZM4 9h14V7H4v2Zm14 0a1 1 0 0 1 1 1h2a3 3 0 0 0-3-3v2Zm2 7l.707-.707l.707.707l-.707.707L20 16ZM5 16v1v-1Zm-3-2a1 1 0 1 1 2 0H2Zm14.707-2.707l4 4l-1.414 1.414l-4-4l1.414-1.414Zm4 5.414l-4 4l-1.414-1.414l4-4l1.414 1.414ZM20 17H5v-2h15v2ZM5 17a3 3 0 0 1-3-3h2a1 1 0 0 0 1 1v2Z\"/>";
const SVG_KEY = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"9\" cy=\"14\" r=\"4\"/><path stroke-linecap=\"round\" d=\"m12 11l3.5-3.5M17 6l-1.5 1.5m0 0L18 10\"/></g>";
const SVG_KNIFE = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"m15 8l-.894-.894a.15.15 0 0 0-.212 0L8 13\"/><path d=\"m12.5 9.5l2.394 2.394a.15.15 0 0 0 .212 0l3.066-3.066a4 4 0 0 0 0-5.656l-.066-.066a.15.15 0 0 0-.212 0L14 7m-9.5 9.5l4-4a2.121 2.121 0 0 1 3 3l-4 4a2.121 2.121 0 0 1-3-3m5 0L7 14\"/></g>";
const SVG_LAMP = "<g fill=\"none\"><path fill=\"currentColor\" d=\"M10.211 20.106L9.764 21zm-1.067-4.42l-.924.382zm-.226-.452l-.79.613zm6.164 0l.79.613zM17 10c0 1.637-.785 3.09-2.004 4.003l1.2 1.6A6.99 6.99 0 0 0 19 10zm-5-5a5 5 0 0 1 5 5h2a7 7 0 0 0-7-7zm-5 5a5 5 0 0 1 5-5V3a7 7 0 0 0-7 7zm2.004 4.003A4.99 4.99 0 0 1 7 10H5a6.99 6.99 0 0 0 2.804 5.603zm1.993 5.74a12.3 12.3 0 0 0-.929-4.44l-1.848.765c.486 1.177.751 2.437.778 3.717zm2.345-.532a3 3 0 0 1-2.684 0L9.764 21a5 5 0 0 0 4.472 0zm.59-3.907a12.3 12.3 0 0 0-.93 4.439l2 .042c.027-1.28.292-2.54.778-3.717zM14.236 21a1.39 1.39 0 0 0 .766-1.215l-2-.042a.61.61 0 0 1 .34-.532zm-5.238-1.215c.01.504.294.979.766 1.215l.894-1.789a.61.61 0 0 1 .34.532zm-1.194-4.182c.15.114.239.18.301.23c.063.052.051.05.023.014l1.58-1.226c-.187-.242-.477-.448-.704-.618zm2.264-.3c-.078-.189-.177-.447-.36-.682l-1.58 1.226c-.013-.018-.016-.027-.003 0l.035.078l.06.143zm4.928-1.3c-.227.17-.518.377-.705.618l1.58 1.226c-.027.035-.039.038.024-.013c.062-.051.15-.117.301-.23zm.784 2.065l.06-.143l.035-.078c.013-.027.01-.018-.003 0l-1.58-1.226c-.183.236-.282.493-.36.683z\"/><path stroke=\"currentColor\" stroke-width=\"2\" d=\"M14.992 16a5.38 5.38 0 0 1-5.984 0\"/></g>";
const SVG_LAYERS = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M12 4L5 7l7 3l7-3z\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"m7.025 10.044l-2.419 1.037a1 1 0 0 0 0 1.838l7 3a1 1 0 0 0 .788 0l7-3a1 1 0 0 0 0-1.838l-2.42-1.037l-2.538 1.088l2.025.868L12 13.912L7.539 12l2.025-.868z\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"m7.025 15.044l-2.419 1.037a1 1 0 0 0 0 1.838l7 3a1 1 0 0 0 .788 0l7-3a1 1 0 0 0 0-1.838l-2.42-1.037l-2.538 1.088l2.025.868L12 18.912L7.539 17l2.025-.868z\" clip-rule=\"evenodd\"/></g>";
const SVG_LINE_UP = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"><path stroke-linejoin=\"round\" d=\"m21 6l-5.293 5.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 0-1.414 0L7 14\"/><path d=\"M3 3v14.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21H21\"/></g>";
const SVG_MENU = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 6h16M4 12h16M4 18h16\"/></g>";
const SVG_MOBILE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M7 7c0-1.886 0-2.828.586-3.414S9.114 3 11 3h2c1.886 0 2.828 0 3.414.586S17 5.114 17 7v10c0 1.886 0 2.828-.586 3.414S14.886 21 13 21h-2c-1.886 0-2.828 0-3.414-.586S7 18.886 7 17z\"/><path d=\"M7 16h10\"/></g>";
const SVG_MONEY = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><rect width=\"18\" height=\"12\" x=\"3\" y=\"6\" rx=\"2\"/><path stroke-linecap=\"round\" d=\"M6 9h2m8 6h2\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/></g>";
const SVG_MORTARBOARD = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\"><path d=\"m4 10l8-4l8 4l-8 4zm16 0v4\"/><path d=\"M7 12v5s.455 2 5 2c4.546 0 5-2 5-2v-5\"/></g>";
const SVG_NOTEBOOK = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><rect width=\"13\" height=\"17\" x=\"6\" y=\"4\" rx=\"2\"/><path stroke-linecap=\"round\" d=\"M15 10V8M4 9h4m-4 4h4m-4 4h4\"/></g>";
const SVG_OIL = "<path fill=\"none\" stroke=\"currentColor\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"m18 8l-5 3l-2-2H7m11-1l3 3m-3-3l-4 7H3V9h4m0 0V4m0 0H4m3 0h3M3 21l1.5-1.5c.08-.08.12-.12.155-.151a2 2 0 0 1 2.69 0c.036.032.075.071.155.151l.149.148a1.91 1.91 0 0 0 2.702 0l.374-.373A1.478 1.478 0 0 1 13 19.5a1.478 1.478 0 0 0 2.275.225l.373-.373a1.91 1.91 0 0 1 2.704 0L20 21\"/>";
const SVG_PACKAGE_CAR = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"16\" cy=\"19\" r=\"2\"/><circle cx=\"9\" cy=\"19\" r=\"2\"/><path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M5 14h6V7m0 0v2H4v8a2 2 0 0 0 2 2h1m4-12h4l4.625 3.7a1 1 0 0 1 .375.78V13m-3-4h-1v4h4m0 0v4a2 2 0 0 1-2 2m-4 0h-3\"/></g>";
const SVG_PAPER = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M18 3H7c-1.886 0-2.828 0-3.414.586S3 5.114 3 7v14l3-1l3 1l3-1l3 1V9m3-6a3 3 0 0 0-3 3v3m3-6a3 3 0 0 1 3 3v2.143c0 .334 0 .501-.077.623a.5.5 0 0 1-.157.157C20.644 9 20.477 9 20.143 9H15\"/><path stroke-linecap=\"round\" d=\"M7 7h4m-3 4H7m0 4h3\"/></g>";
const SVG_PIPETTE = "<g fill=\"none\"><path fill=\"currentColor\" d=\"M16 12a1 1 0 1 0 0 2zm-1.568 1.568l-.707-.707zm-3.625.239l-.707.707zm-.614-.614l-.707.707zm.24-3.625l-.708-.707zM20 8a4 4 0 0 1-4 4v2a6 6 0 0 0 6-6zm-4-4a4 4 0 0 1 4 4h2a6 6 0 0 0-6-6zm-4 4a4 4 0 0 1 4-4V2a6 6 0 0 0-6 6zm-1.1 2.514l.24-.24l-1.415-1.413l-.239.239zm.614 2.586l-.614-.614L9.486 13.9l.614.614zm2.211-.24l-.239.24l1.414 1.414l.24-.24zm1.414 1.415c.158-.158.446-.275.861-.275v-2c-.738 0-1.617.203-2.275.86zm-5.04.239a3.395 3.395 0 0 0 4.801 0L13.486 13.1a1.395 1.395 0 0 1-1.972 0zM9.487 9.1a3.394 3.394 0 0 0 0 4.8l1.414-1.414a1.395 1.395 0 0 1 0-1.972zM10 8c0 .415-.117.703-.275.86l1.414 1.415C11.797 9.617 12 8.738 12 8z\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"m6.5 15.5l3-3l2 2l-3 3l-2.199 1.32a.45.45 0 0 1-.55-.068l-.503-.504a.45.45 0 0 1-.067-.55z\"/></g>";
const SVG_PIZZA = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M11.86 4a16 16 0 0 1 9.528 3.044c.113.082.17.123.18.185s-.034.119-.12.232l-9.213 12.227c-.108.143-.162.215-.236.216c-.074 0-.13-.07-.24-.212L2.334 7.628c-.087-.112-.131-.168-.123-.23s.065-.104.177-.189a16 16 0 0 1 9.472-3.208Z\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M11.887 7a13 13 0 0 1 7.695 2.44c.113.082.17.122.18.185c.01.062-.033.119-.119.232l-7.408 9.83c-.108.144-.162.216-.236.217c-.074 0-.13-.07-.24-.212l-7.578-9.7c-.087-.112-.131-.168-.123-.23c.009-.063.065-.105.177-.188A13 13 0 0 1 11.887 7Z\"/><path fill=\"currentColor\" d=\"M12 10a1 1 0 1 1-2 0a1 1 0 0 1 2 0m4.5 2.8a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0m-5.5 1.6a1.7 1.7 0 1 1-3.4 0a1.7 1.7 0 0 1 3.4 0\"/></g>";
const SVG_ROAD = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"><path d=\"m9.096 20.793l2.831-6.136c.024-.05.035-.075.051-.083a.05.05 0 0 1 .044 0c.016.008.027.033.05.083l2.832 6.136c.03.063.044.095.039.114a.05.05 0 0 1-.034.033c-.02.005-.05-.01-.113-.042l-2.76-1.38h0a.1.1 0 0 0-.027-.011h-.018a.1.1 0 0 0-.027.01h0l-2.76 1.381c-.063.031-.094.047-.113.042a.05.05 0 0 1-.034-.033c-.005-.019.01-.05.039-.114ZM5 17L8 3m11 14L16 3m-4 7V8\"/><path d=\"M17 17h.8c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 15.48 21 14.92 21 13.8V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 3 18.92 3 17.8 3H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 4.52 3 5.08 3 6.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 17 5.08 17 6.2 17H7\"/></g>";
const SVG_SEND = "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M18.298 5.683c-.38.068-.916.244-1.776.53L10.03 8.378c-.828.276-1.412.471-1.832.635a5 5 0 0 0-.452.199c-.086.045-.116.07-.118.07a1 1 0 0 0 0 1.437a1 1 0 0 0 .118.071c.1.053.245.118.452.2c.42.163 1.004.358 1.832.634l.056.019c.273.09.513.17.734.287a3 3 0 0 1 1.25 1.25c.117.22.197.46.287.734l.02.056c.275.828.47 1.412.634 1.832a4 4 0 0 0 .199.452c.045.086.07.116.07.118a1 1 0 0 0 1.437 0a1 1 0 0 0 .071-.118c.053-.1.118-.245.2-.453c.163-.42.358-1.003.634-1.83l2.163-6.491c.287-.86.463-1.398.53-1.777l.005-.023zm.259-.023l-.01-.001zm-.216-.208l-.001-.009zm-.393-1.738c.55-.098 1.305-.127 1.885.453s.55 1.334.453 1.885c-.096.542-.323 1.221-.578 1.987l-.024.072l-2.164 6.49l-.01.03c-.264.792-.474 1.424-.659 1.896c-.173.445-.378.905-.688 1.227a3 3 0 0 1-4.326 0c-.31-.322-.515-.782-.688-1.227c-.185-.472-.395-1.104-.66-1.897l-.01-.028c-.12-.361-.147-.433-.176-.488a1 1 0 0 0-.417-.417c-.055-.03-.127-.056-.488-.177l-.028-.01c-.793-.264-1.425-.474-1.898-.659c-.444-.173-.904-.378-1.226-.688a3 3 0 0 1 0-4.326c.322-.31.782-.515 1.226-.688a45 45 0 0 1 1.898-.66l.028-.01l6.491-2.163l.072-.024c.766-.255 1.445-.482 1.987-.578\" clip-rule=\"evenodd\"/>";
const SVG_SETTING_ALT_LINE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M3.082 13.945c-.529-.95-.793-1.426-.793-1.945s.264-.994.793-1.944L4.43 7.63l1.426-2.381c.559-.933.838-1.4 1.287-1.66c.45-.259.993-.267 2.08-.285L12 3.26l2.775.044c1.088.018 1.631.026 2.08.286s.73.726 1.288 1.659L19.57 7.63l1.35 2.426c.528.95.792 1.425.792 1.944s-.264.994-.793 1.944L19.57 16.37l-1.426 2.381c-.559.933-.838 1.4-1.287 1.66c-.45.259-.993.267-2.08.285L12 20.74l-2.775-.044c-1.088-.018-1.631-.026-2.08-.286s-.73-.726-1.288-1.659L4.43 16.37z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></g>";
const SVG_SHOP = "<path fill=\"currentColor\" d=\"M4.621 4.515c.182-.728.273-1.091.544-1.303C5.437 3 5.812 3 6.562 3h10.876c.75 0 1.125 0 1.397.212c.27.212.362.575.544 1.303l1.203 4.814c.097.388.146.581.135.739a1 1 0 0 1-.69.883c-.15.049-.354.049-.763.049c-.533 0-.8 0-1.023-.052a2 2 0 0 1-1.393-1.18c-.089-.212-.132-.47-.217-.983c-.024-.144-.036-.216-.05-.235a.1.1 0 0 0-.162 0c-.014.019-.026.09-.05.235l-.081.489l-.018.1A2 2 0 0 1 14.352 11h-.204a2 2 0 0 1-1.936-1.726l-.081-.49c-.024-.143-.036-.215-.05-.234a.1.1 0 0 0-.162 0c-.014.019-.026.09-.05.235l-.081.489l-.018.1A2 2 0 0 1 9.852 11h-.204A2 2 0 0 1 7.73 9.374l-.018-.1l-.081-.49c-.024-.143-.036-.215-.05-.234a.1.1 0 0 0-.162 0c-.014.019-.026.09-.05.235c-.085.514-.128.77-.217.983a2 2 0 0 1-1.392 1.18C5.536 11 5.27 11 4.736 11c-.409 0-.613 0-.763-.049a1 1 0 0 1-.69-.883c-.01-.158.038-.351.135-.739z\"/><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M5.017 12.5C5 12.921 5 13.415 5 14v6c0 .943 0 1.414.293 1.707S6.057 22 7 22h3v-4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v4h3c.943 0 1.414 0 1.707-.293S19 20.943 19 20v-6c0-.585 0-1.079-.017-1.5c-.365 0-.738-.011-1.083-.091a3.5 3.5 0 0 1-1.4-.682c-.584.47-1.32.754-2.113.772l-.126.001h-.148A3.5 3.5 0 0 1 12 11.726c-.584.47-1.32.754-2.113.772l-.126.001h-.148a3.5 3.5 0 0 1-2.113-.773c-.404.325-.88.56-1.4.682c-.345.08-.718.09-1.083.091\" clip-rule=\"evenodd\"/>";
const SVG_SIGN_OUT = "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M21.95 11h-9.536l3.293-3.293l-1.414-1.414l-5 5l-.707.707l.707.707l5 5l1.414-1.414L12.414 13h9.537c-.502 5.053-4.766 9-9.951 9c-5.523 0-10-4.477-10-10S6.477 2 12 2c5.185 0 9.449 3.947 9.95 9\" clip-rule=\"evenodd\"/>";
const SVG_SPARKLE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z\"/></g>";
const SVG_STAR = "<path fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" d=\"M10.144 6.628c.786-1.961 1.18-2.942 1.856-2.942s1.07.98 1.856 2.942l.037.09c.444 1.109.666 1.663 1.12 2c.452.336 1.047.39 2.236.496l.214.019c1.946.174 2.92.261 3.127.88c.209.62-.514 1.277-1.96 2.591l-.481.44c-.732.665-1.098.998-1.268 1.434a2 2 0 0 0-.08.25c-.111.454-.004.937.21 1.902l.067.3c.393 1.775.59 2.662.247 3.045a1 1 0 0 1-.481.296c-.496.136-1.2-.438-2.61-1.586c-.925-.754-1.388-1.131-1.919-1.216a2 2 0 0 0-.63 0c-.532.085-.994.462-1.92 1.216c-1.408 1.148-2.113 1.722-2.609 1.586a1 1 0 0 1-.48-.296c-.344-.383-.147-1.27.246-3.044l.067-.301c.214-.966.321-1.448.21-1.903a2 2 0 0 0-.08-.25c-.17-.435-.536-.768-1.268-1.434l-.482-.439c-1.445-1.314-2.168-1.972-1.96-2.59c.209-.62 1.182-.707 3.128-.881l.214-.02c1.19-.106 1.784-.159 2.237-.496s.675-.89 1.12-1.998z\"/>";
const SVG_STAR_FILL = "<path fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\" d=\"M10.144 6.628c.786-1.961 1.18-2.942 1.856-2.942s1.07.98 1.856 2.942l.037.09c.444 1.109.666 1.663 1.12 2c.452.336 1.047.39 2.236.496l.214.019c1.946.174 2.92.261 3.127.88c.209.62-.514 1.277-1.96 2.591l-.481.44c-.732.665-1.098.998-1.268 1.434a2 2 0 0 0-.08.25c-.111.454-.004.937.21 1.902l.067.3c.393 1.775.59 2.662.247 3.045a1 1 0 0 1-.481.296c-.496.136-1.2-.438-2.61-1.586c-.925-.754-1.388-1.131-1.919-1.216a2 2 0 0 0-.63 0c-.532.085-.994.462-1.92 1.216c-1.408 1.148-2.113 1.722-2.609 1.586a1 1 0 0 1-.48-.296c-.344-.383-.147-1.27.246-3.044l.067-.301c.214-.966.321-1.448.21-1.903a2 2 0 0 0-.08-.25c-.17-.435-.536-.768-1.268-1.434l-.482-.439c-1.445-1.314-2.168-1.972-1.96-2.59c.209-.62 1.182-.707 3.128-.881l.214-.02c1.19-.106 1.784-.159 2.237-.496s.675-.89 1.12-1.998z\"/>";
const SVG_STETHOSCOPE = "<g fill=\"none\"><circle cx=\"19\" cy=\"14\" r=\"2\" fill=\"currentColor\"/><circle cx=\"9\" cy=\"13\" r=\"2\" fill=\"currentColor\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M19 14v2a5 5 0 0 1-5 5h-2c-2.5 0-3-1.6-3-8m0-1c3.959 0 4.98-2.938 5-5.907a.15.15 0 0 0-.083-.134L12 5m-3 7c-3.959 0-4.98-2.938-5-5.907c0-.057.032-.109.083-.134L6 5\"/></g>";
const SVG_SUITCASE = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M6 9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zm3-2V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m-5 4h4\"/><rect width=\"3\" height=\"3\" x=\"7\" y=\"19\" fill=\"currentColor\" rx=\".5\"/><rect width=\"3\" height=\"3\" x=\"14\" y=\"19\" fill=\"currentColor\" rx=\".5\"/></g>";
const SVG_TARGET = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"12\" cy=\"12\" r=\"7\"/><circle cx=\"12\" cy=\"12\" r=\"2\" fill=\"currentColor\"/><path stroke-linecap=\"round\" d=\"M7.05 7.05L4 4m12.95 3.05L20 4m0 16l-3.05-3.05M4 20l3.05-3.05\"/></g>";
const SVG_TIE = "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M9 7V3h6v4M9 7L7 19l5 2l5-2l-2-12M9 7h6m-3.5 5.5H9\"/>";
const SVG_TOOTH = "<path fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" d=\"M12 16.375c1.412 0 2.559 2.625 3.5 2.625c1.882 0 4.5-7 4.5-10.937C20 6.383 18.382 5 16.5 5S13.412 7 12 7S9.382 5 7.5 5S4 6.313 4 8.063C4 12 6.618 19 8.5 19c.941 0 2.088-2.625 3.5-2.625Z\"/>";
const SVG_TROPHY = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M16.5 20.5h-9\"/><path fill=\"currentColor\" d=\"M13 18.5a1 1 0 1 1-2 0zm-2 0V16h2v2.5z\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M10.5 9.5h3m-8 5s-2-1.5-2-4v-2a2 2 0 1 1 4 0v1m11 5s2-1.5 2-4v-2a2 2 0 1 0-4 0v1\"/><path stroke=\"currentColor\" stroke-width=\"2\" d=\"M16.5 11.36V7.5a2 2 0 0 0-2-2h-5a2 2 0 0 0-2 2v3.86a4 4 0 0 0 1.781 3.328l2.164 1.442a1 1 0 0 0 1.11 0l2.164-1.442a4 4 0 0 0 1.781-3.329Z\"/></g>";
const SVG_USER = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"><path d=\"M19.727 20.447c-.455-1.276-1.46-2.403-2.857-3.207S13.761 16 12 16s-3.473.436-4.87 1.24s-2.402 1.931-2.857 3.207\"/><circle cx=\"12\" cy=\"8\" r=\"4\"/></g>";
const SVG_VIDEO = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path stroke-linecap=\"round\" stroke-linejoin=\"round\" d=\"M16.211 11.106L9.737 7.868A1.2 1.2 0 0 0 8 8.942v6.116a1.2 1.2 0 0 0 1.737 1.074l6.474-3.238a1 1 0 0 0 0-1.788\"/><circle cx=\"12\" cy=\"12\" r=\"9\"/></g>";
const SVG_WALLET_ALT = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M14.25 4h-4.5C6.568 4 4.977 4 3.989 5.004S3 7.624 3 10.857v2.286c0 3.232 0 4.849.989 5.853C4.977 20 6.568 20 9.75 20h4.5c3.182 0 4.773 0 5.762-1.004s.988-2.62.988-5.853v-2.286c0-3.232 0-4.849-.988-5.853C19.023 4 17.432 4 14.25 4Z\"/><path stroke-linecap=\"round\" d=\"M7 8h3\"/><path d=\"M19 16h-2c-.943 0-1.414 0-1.707-.293S15 14.943 15 14s0-1.414.293-1.707S16.057 12 17 12h2c.943 0 1.414 0 1.707.293S21 13.057 21 14s0 1.414-.293 1.707S19.943 16 19 16Z\"/></g>";
const SVG_WATER = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path stroke-linecap=\"round\" d=\"M12 18a2 2 0 0 1-1.932-1.482\"/><path d=\"M10.424 4.679c.631-1.073.947-1.61 1.398-1.69a1 1 0 0 1 .356 0c.451.08.767.617 1.398 1.69l1.668 2.836a27.2 27.2 0 0 1 2.707 6.315c1.027 3.593-1.67 7.17-5.408 7.17h-1.086c-3.737 0-6.435-3.577-5.408-7.17a27.2 27.2 0 0 1 2.707-6.315z\"/></g>";
const SVG_WIDGET = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"><rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"/></g>";
const SVG_WIFI = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 8a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0m-3 4h.01\"/></g>";

const APP_ICON_MARKUP: Record<AppIconKey, string> = {
  "pets": SVG_PETS,
  "charity": SVG_CHARITY,
  "betting": SVG_BETTING,
  "petty-cash": SVG_PETTY_CASH,
  "tournament-prize": SVG_TOURNAMENT_PRIZE,
  "add": SVG_ADD,
  "arhive": SVG_ARHIVE,
  "arhive-export": SVG_ARHIVE_EXPORT,
  "arrow-down": SVG_ARROW_DOWN,
  "arrow-left": SVG_ARROW_LEFT,
  "arrow-right": SVG_ARROW_RIGHT,
  "arrow-top": SVG_ARROW_TOP,
  "back": SVG_BACK,
  "bag": SVG_BAG,
  "basket": SVG_BASKET,
  "bed": SVG_BED,
  "calendar": SVG_CALENDAR,
  "candlestick": SVG_CANDLESTICK,
  "chart": SVG_CHART,
  "chat-smile": SVG_CHAT_SMILE,
  "check-fill": SVG_CHECK_FILL,
  "check-ring": SVG_CHECK_RING,
  "chield-check": SVG_CHIELD_CHECK,
  "close-round": SVG_CLOSE_ROUND,
  "colum-up": SVG_COLUM_UP,
  "credit-card": SVG_CREDIT_CARD,
  "critical": SVG_CRITICAL,
  "desktop": SVG_DESKTOP,
  "download": SVG_DOWNLOAD,
  "drink": SVG_DRINK,
  "e-mail": SVG_E_MAIL,
  "edit": SVG_EDIT,
  "expand-down": SVG_EXPAND_DOWN,
  "expand-left": SVG_EXPAND_LEFT,
  "expand-right": SVG_EXPAND_RIGHT,
  "favorite": SVG_FAVORITE,
  "filter": SVG_FILTER,
  "flash": SVG_FLASH,
  "gamepad": SVG_GAMEPAD,
  "gift": SVG_GIFT,
  "group": SVG_GROUP,
  "home": SVG_HOME,
  "horizontal-switch": SVG_HORIZONTAL_SWITCH,
  "key": SVG_KEY,
  "knife": SVG_KNIFE,
  "lamp": SVG_LAMP,
  "layers": SVG_LAYERS,
  "line-up": SVG_LINE_UP,
  "load-circle": SVG_LOAD_CIRCLE,
  "meatballs-menu": SVG_MEATBALLS_MENU,
  "menu": SVG_MENU,
  "mobile": SVG_MOBILE,
  "money": SVG_MONEY,
  "mortarboard": SVG_MORTARBOARD,
  "notebook": SVG_NOTEBOOK,
  "oil": SVG_OIL,
  "package-car": SVG_PACKAGE_CAR,
  "paper": SVG_PAPER,
  "pie-chart": SVG_PIE_CHART,
  "pipette": SVG_PIPETTE,
  "pizza": SVG_PIZZA,
  "refresh": SVG_REFRESH,
  "refund-back": SVG_UNDO_ARROW,
  "road": SVG_ROAD,
  "search": SVG_SEARCH,
  "send": SVG_SEND,
  "setting-alt-line": SVG_SETTING_ALT_LINE,
  "setting-line": SVG_SETTING_LINE,
  "shop": SVG_SHOP,
  "sign-out": SVG_SIGN_OUT,
  "sparkle": SVG_SPARKLE,
  "star": SVG_STAR,
  "star-fill": SVG_STAR_FILL,
  "stat": SVG_STAT,
  "stethoscope": SVG_STETHOSCOPE,
  "suitcase": SVG_SUITCASE,
  "table": SVG_TABLE,
  "target": SVG_TARGET,
  "tie": SVG_TIE,
  "tooth": SVG_TOOTH,
  "trash": SVG_TRASH,
  "trophy": SVG_TROPHY,
  "user": SVG_USER,
  "video": SVG_VIDEO,
  "wallet": SVG_WALLET,
  "wallet-alt": SVG_WALLET_ALT,
  "water": SVG_WATER,
  "widget": SVG_WIDGET,
  "wifi": SVG_WIFI,
};

/** Renders a registered icon inline as an SVG inheriting currentColor. */
export function AppIcon({ name, ...props }: AppIconProps & { name: AppIconKey }) {
  return <InlineSvg iconName={name} markup={APP_ICON_MARKUP[name]} {...props} />;
}

export const ArrowDownLeft = /*#__PURE__*/ icon("arrow-down", SVG_ARROW_DOWN, 45);
export const ArrowDownRight = /*#__PURE__*/ icon("arrow-down", SVG_ARROW_DOWN, -45);
export const ArrowLeft = /*#__PURE__*/ icon("arrow-left", SVG_ARROW_LEFT);
export const ArrowLeftRight = /*#__PURE__*/ icon("horizontal-switch", SVG_HORIZONTAL_SWITCH);
export const ArrowRight = /*#__PURE__*/ icon("arrow-right", SVG_ARROW_RIGHT);
export const ArrowRightLeft = /*#__PURE__*/ icon("horizontal-switch", SVG_HORIZONTAL_SWITCH);
export const ArrowUpRight = /*#__PURE__*/ icon("arrow-top", SVG_ARROW_TOP, 45);
export const Banknote = /*#__PURE__*/ icon("money", SVG_MONEY);
export const CalendarDays = /*#__PURE__*/ icon("calendar", SVG_CALENDAR);
export const CarTaxiFront = /*#__PURE__*/ icon("road", SVG_ROAD);
export const ChartNoAxesCombined = /*#__PURE__*/ icon("chart", SVG_CHART);
export const ChevronDown = /*#__PURE__*/ icon("expand-down", SVG_EXPAND_DOWN);
export function Clipboard({ size = 24, style, ...props }: AppIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon="clipboard"
      aria-hidden={props["aria-label"] ? undefined : true}
      role={props["aria-label"] ? "img" : undefined}
      {...props}
      style={{ display: "inline-block", flexShrink: 0, ...style }}
    >
      <rect x="8" y="2.5" width="8" height="4" rx="1.25" />
      <path d="M16 4.5h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h2" />
    </svg>
  );
}
export const Coffee = /*#__PURE__*/ icon("drink", SVG_DRINK);
export const CreditCard = /*#__PURE__*/ icon("credit-card", SVG_CREDIT_CARD);
export const Delete = /*#__PURE__*/ icon("back", SVG_BACK);
export const Fuel = /*#__PURE__*/ icon("oil", SVG_OIL);
export const Landmark = /*#__PURE__*/ icon("notebook", SVG_NOTEBOOK);
export const Laptop = /*#__PURE__*/ icon("desktop", SVG_DESKTOP);
export const Layers = /*#__PURE__*/ icon("layers", SVG_LAYERS);
export const List = /*#__PURE__*/ icon("menu", SVG_MENU);
export const LogOut = /*#__PURE__*/ icon("sign-out", SVG_SIGN_OUT);
export const Palette = /*#__PURE__*/ icon("pipette", SVG_PIPETTE);
export const PiggyBank = /*#__PURE__*/ icon("wallet-alt", SVG_WALLET_ALT);
export const ReceiptText = /*#__PURE__*/ icon("paper", SVG_PAPER);
export const Send = /*#__PURE__*/ icon("send", SVG_SEND);
export const Shapes = /*#__PURE__*/ icon("widget", SVG_WIDGET);
export const ShoppingBag = /*#__PURE__*/ icon("bag", SVG_BAG);
export const ShoppingCart = /*#__PURE__*/ icon("basket", SVG_BASKET);
export const SlidersHorizontal = /*#__PURE__*/ icon("filter", SVG_FILTER);
export const Smartphone = /*#__PURE__*/ icon("mobile", SVG_MOBILE);
export const Sparkles = /*#__PURE__*/ icon("sparkle", SVG_SPARKLE);
export const Swap = /*#__PURE__*/ icon("horizontal-switch", SVG_HORIZONTAL_SWITCH);
export const Star = /*#__PURE__*/ icon("star", SVG_STAR);
export const StarFilled = /*#__PURE__*/ icon("star-fill", SVG_STAR_FILL);
export const Target = /*#__PURE__*/ icon("target", SVG_TARGET);
export const TrendingUp = /*#__PURE__*/ icon("line-up", SVG_LINE_UP);
export const User = /*#__PURE__*/ icon("user", SVG_USER);
export const UtensilsCrossed = /*#__PURE__*/ icon("knife", SVG_KNIFE);
export const Zap = /*#__PURE__*/ icon("flash", SVG_FLASH);
