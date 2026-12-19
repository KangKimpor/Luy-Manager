import { icon } from "./app-icon-base";

/**
 * Form, filter and row-action icons used by client components outside the
 * category picker. Keeping these separate from the full category-icon registry
 * keeps /transactions, /budgets, /accounts, /settings and /login from shipping
 * ~30 KB of unused category SVGs.
 */
export const SVG_ARHIVE = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M3 7c0-1.886 0-2.828.586-3.414S5.114 3 7 3h10c1.886 0 2.828 0 3.414.586S21 5.114 21 7v10c0 1.886 0 2.828-.586 3.414S18.886 21 17 21H7c-1.886 0-2.828 0-3.414-.586S3 18.886 3 17z\"/><path d=\"M3 10c0 .932 0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C4.602 13 5.068 13 6 13h.675c.581 0 .872 0 1.104.134a1 1 0 0 1 .164.118c.2.178.292.453.476 1.005l.125.376c.22.66.33.99.592 1.178c.262.189.61.189 1.306.189h3.117c.695 0 1.043 0 1.305-.189c.262-.188.372-.518.592-1.178l.125-.376c.184-.552.276-.827.476-1.005a1 1 0 0 1 .164-.118c.232-.134.523-.134 1.104-.134H18c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C21 11.398 21 10.932 21 10\"/></g>";
export const SVG_ARHIVE_EXPORT = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M3 11c0 .932 0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C4.602 14 5.068 14 6 14h.675c.581 0 .872 0 1.104.134a1 1 0 0 1 .164.118c.2.178.292.453.476 1.005l.125.376c.22.66.33.99.592 1.178c.262.189.61.189 1.306.189h3.117c.695 0 1.043 0 1.305-.189s.372-.518.592-1.178l.125-.376c.184-.552.276-.827.476-1.005a1 1 0 0 1 .164-.118c.232-.134.523-.134 1.104-.134H18c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C21 12.398 21 11.932 21 11\"/><path d=\"M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2ZM8.5 9.5L12 7m0 0l3.5 2.5M12 7v6\"/></g>";
export const SVG_CHECK_FILL = "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18m-.232-5.36l5-6l-1.536-1.28l-4.3 5.159l-2.225-2.226l-1.414 1.414l3 3l.774.774z\" clip-rule=\"evenodd\"/>";
export const SVG_CHECK_RING = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12l3 3l5-6\"/></g>";
export const SVG_CLOSE_ROUND = "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"M18 6L6 18M6 6l12 12\"/>";
export const SVG_DOWNLOAD = "<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M9.5 11.878c-.492.394-.89.903-1.152 1.487l-.004.01q-.117.261-.196.429a2.4 2.4 0 0 1-.201.36a2 2 0 0 1-.533.527a2 2 0 0 1-.7.27c-.2.04-.442.04-.65.04H6a2 2 0 0 0 0 4h12a2 2 0 1 0 0-4h-.064c-.208 0-.45 0-.65-.04a2 2 0 0 1-.7-.27a2 2 0 0 1-.533-.528a2.4 2.4 0 0 1-.201-.36a23 23 0 0 1-.196-.428l-.004-.01a4 4 0 0 0-1.152-1.488V9.545a6.02 6.02 0 0 1 2.976 3.002a24 24 0 0 0 .207.452h.02c.064.002.151.002.297.002a4 4 0 0 1 0 8H6a4 4 0 1 1 0-8c.146 0 .233 0 .297-.002h.02l.025-.053c.042-.089.098-.213.182-.4a6.02 6.02 0 0 1 2.976-3zm8.202 1.156\" clip-rule=\"evenodd\"/><path fill=\"currentColor\" d=\"m12 3l-.707-.707l.707-.707l.707.707zm1 10a1 1 0 1 1-2 0zM7.293 6.293l4-4l1.414 1.414l-4 4zm5.414-4l4 4l-1.414 1.414l-4-4zM13 3v10h-2V3z\"/>";
export const SVG_E_MAIL = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path stroke-linecap=\"round\" d=\"M21 12a9 9 0 1 0-6.67 8.693\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><path stroke-linecap=\"round\" d=\"M16 9v4.5a2.5 2.5 0 0 0 5 0V12\"/></g>";
export const SVG_EDIT = "<g fill=\"none\"><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"2\" d=\"m13.586 7.414l-7.194 7.194c-.195.195-.292.292-.36.41c-.066.119-.1.252-.166.52l-.664 2.654c-.09.36-.135.541-.035.641s.28.055.641-.035l2.655-.664c.267-.066.4-.1.518-.167c.119-.067.216-.164.41-.359l7.195-7.194c.667-.666 1-1 1-1.414s-.333-.748-1-1.414l-.172-.172c-.667-.666-1-1-1.414-1s-.748.334-1.414 1Z\"/><path fill=\"currentColor\" d=\"m12.5 7.5l3-2l3 3l-2 3z\"/></g>";
export const SVG_MEATBALLS_MENU = "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\"><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"6\" cy=\"12\" r=\"1\"/><circle cx=\"18\" cy=\"12\" r=\"1\"/></g>";
export const SVG_SEARCH = "<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><circle cx=\"11\" cy=\"11\" r=\"7\"/><path stroke-linecap=\"round\" d=\"m20 20l-3-3\"/></g>";
export const SVG_STAT = "<g fill=\"none\" stroke=\"currentColor\" stroke-linejoin=\"round\"><rect width=\"4\" height=\"13\" x=\"18\" y=\"7\" rx=\"1\"/><rect width=\"4\" height=\"7\" x=\"10\" y=\"13\" rx=\"1\"/><rect width=\"4\" height=\"11\" x=\"2\" y=\"9\" rx=\"1\"/></g>";
export const SVG_TABLE = "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M15 9h6v9c0 .943 0 1.414-.293 1.707S19.943 20 19 20h-4zM3 9h6v11H5c-.943 0-1.414 0-1.707-.293S3 18.943 3 18zm6 0h6v11H9zM3 6c0-.943 0-1.414.293-1.707S4.057 4 5 4h14c.943 0 1.414 0 1.707.293S21 5.057 21 6v3H3z\"/>";
export const SVG_TRASH = "<g fill=\"none\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M21 6H3v3a2 2 0 0 1 2 2v4c0 2.828 0 4.243.879 5.121C6.757 21 8.172 21 11 21h2c2.829 0 4.243 0 5.121-.879c.88-.878.88-2.293.88-5.121v-4a2 2 0 0 1 2-2zm-10.5 5a1 1 0 0 0-2 0v5a1 1 0 1 0 2 0zm5 0a1 1 0 0 0-2 0v5a1 1 0 1 0 2 0z\" clip-rule=\"evenodd\"/><path stroke=\"currentColor\" stroke-linecap=\"round\" stroke-width=\"2\" d=\"M10.068 3.37c.114-.106.365-.2.715-.267A6.7 6.7 0 0 1 12 3c.44 0 .868.036 1.217.103s.6.161.715.268\"/></g>";
export const SVG_UNDO_ARROW = "<path fill=\"currentColor\" d=\"m4 8l-.707.707L2.586 8l.707-.707zm5 12a1 1 0 1 1 0-2zm-.707-6.293l-5-5l1.414-1.414l5 5zm-5-6.414l5-5l1.414 1.414l-5 5zM4 7h10.5v2H4zm10.5 13H9v-2h5.5zm6.5-6.5a6.5 6.5 0 0 1-6.5 6.5v-2a4.5 4.5 0 0 0 4.5-4.5zM14.5 7a6.5 6.5 0 0 1 6.5 6.5h-2A4.5 4.5 0 0 0 14.5 9z\"/>";

export const Activity = /*#__PURE__*/ icon("stat", SVG_STAT);
export const Archive = /*#__PURE__*/ icon("arhive", SVG_ARHIVE);
export const ArchiveRestore = /*#__PURE__*/ icon("arhive-export", SVG_ARHIVE_EXPORT);
export const Check = /*#__PURE__*/ icon("check-fill", SVG_CHECK_FILL);
export const CheckCircle2 = /*#__PURE__*/ icon("check-ring", SVG_CHECK_RING);
export const Download = /*#__PURE__*/ icon("download", SVG_DOWNLOAD);
export const Ellipsis = /*#__PURE__*/ icon("meatballs-menu", SVG_MEATBALLS_MENU);
export const FileSpreadsheet = /*#__PURE__*/ icon("table", SVG_TABLE);
export const Mail = /*#__PURE__*/ icon("e-mail", SVG_E_MAIL);
export const Pencil = /*#__PURE__*/ icon("edit", SVG_EDIT);
export const RotateCcw = /*#__PURE__*/ icon("refund-back", SVG_UNDO_ARROW);
export const Search = /*#__PURE__*/ icon("search", SVG_SEARCH);
export const Trash2 = /*#__PURE__*/ icon("trash", SVG_TRASH);
export const Undo2 = /*#__PURE__*/ icon("refund-back", SVG_UNDO_ARROW);
export const X = /*#__PURE__*/ icon("close-round", SVG_CLOSE_ROUND);
