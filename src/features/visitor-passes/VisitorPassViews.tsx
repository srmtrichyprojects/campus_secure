import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import * as XLSX from "xlsx";
import { roleMeta } from "@/core/auth/roleMeta";
import { DEFAULT_INSTITUTION } from "@/core/config/institutions";
import { Field } from "@/core/ui/primitives";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleUserRound,
  Clock3,
  DoorOpen,
  Download,
  Eye,
  FileClock,
  FileSpreadsheet,
  FileText,
  Filter,
  HeartHandshake,
  History,
  Home,
  IdCard,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Mic,
  MoreVertical,
  Pencil,
  PieChart,
  Plus,
  QrCode,
  RefreshCw,
  ScanFace,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TicketCheck,
  Trash2,
  TrendingUp,
  Upload,
  UploadCloud,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { API_BASE_URL } from "@/core/api/apiConfig";
import { apiFetch } from "@/core/api/httpClient";
import { MAX_EXCEL_FILE_BYTES } from "@/core/security/excelSafe";
import { useLanguage, translateStatusText } from "@/core/i18n/i18n";
import { saveOrShareBlob } from "@/core/platform/mobileDownloads";
import type { Screen } from "@/core/types";
import { Button, Status, TopBar } from "@/core/ui/primitives";

export type VisitorPassStatus = "Active" | "Expiring Soon" | "Cancelled" | "Revoked";
export type VisitorPassFilters = {
  query: string;
  status: "All statuses" | VisitorPassStatus;
  eventDate: string;
};
export type VisitorPass = {
  visitorName: string;
  studentNo?: string;
  passNumber: string;
  photo: string;
  eventName: string;
  purpose: string;
  eventDate: string;
  fromDate?: string;
  toDate?: string;
  areas: string[];
  phone: string;
  coordinatorName: string;
  coordinatorNumber: string;
  createdAt: string;
  status: VisitorPassStatus;
  supervisor: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelledByNumber?: string;
  cancellationReason?: string;
  entryType?: "student" | "visitor";
};

const configuredVisitorAreas = ["Main Block", "Administrative Block", "Academic Block", "Library", "Laboratory Block", "Auditorium", "Sports Complex"];
const mockCreatedAt = (hour: string) => `${new Date().toISOString().slice(0, 10)}T${hour}:00`;
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (days: number, hour: string) => { const d = new Date(); d.setDate(d.getDate() - days); return `${d.toISOString().slice(0, 10)}T${hour}:00`; };
const daysFromToday = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
export const initialVisitorPasses: VisitorPass[] = [];

export const blankVisitorPass: VisitorPass = { visitorName: "", passNumber: "", photo: "", eventName: "", purpose: "", eventDate: today, areas: [], phone: "", coordinatorName: "", coordinatorNumber: "", createdAt: new Date().toISOString(), status: "Active", supervisor: "" };

const passTone = (status: VisitorPassStatus) => status === "Active" ? "green" : (status === "Cancelled" || status === "Revoked") ? "red" : "amber";
const displayPassTime = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const displayVisitDate = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { dateStyle: "medium" });

export function nextVisitorPassNumber(passes: VisitorPass[]) {
  const highestSequence = passes.reduce((highest, pass) => {
    const sequence = Number(pass.passNumber.replace(/\D/g, ""));
    return Number.isFinite(sequence) ? Math.max(highest, sequence) : highest;
  }, 0);
  return `VP${String(highestSequence + 1).padStart(5, "0")}`;
}

export function AccessSupervisorHome({ go, todayCount }: { go: (screen: Screen) => void; todayCount: number }) {
  const meta = roleMeta["access-supervisor"];
  return <>
    <TopBar title={DEFAULT_INSTITUTION} subtitle="Access Supervisor Portal" collegeBrand />
    <div className="page-content access-home">
      <section className="profile-head">
        <button className="profile-avatar" onClick={() => go("profile")} aria-label="Open profile">{meta.initials}</button>
        <div><h1>{meta.name}</h1><p><MapPin size={12} />{meta.scope}</p></div>
      </section>
      <section className="visitor-summary"><div><span>TODAY&apos;S VISITOR PASSES</span><strong>{todayCount}</strong><p>Issued by you</p></div><div className="round-icon"><TicketCheck size={27} /></div></section>
      <div className="section-heading compact"><div><h2>Campus Operations</h2></div></div>
      <div className="admin-list access-module-list">
        <button onClick={() => go("visitor-pass")}><span><TicketCheck size={21} /></span><div><strong>Visitor Pass Action</strong></div><ChevronRight size={18} /></button>
      </div>
    </div>
  </>;
}

export type VisitorPassDraft = Omit<VisitorPass, "passNumber" | "createdAt" | "status" | "supervisor">;

export type EventDetails = {
  eventName: string;
  purpose: string;
  fromDate: string;
  toDate: string;
  venue: string;
  coordinatorName: string;
  coordinatorNumber: string;
};

export const blankEventDetails: EventDetails = { eventName: "", purpose: "", fromDate: "", toDate: "", venue: "", coordinatorName: "", coordinatorNumber: "" };
const eventPurposes = ["Student Event", "Academic Event", "Workshop", "Seminar", "Conference", "Competition"];

function validateEventDetails(details: EventDetails) {
  const errors: Record<string, string> = {};
  const coordinatorDigits = details.coordinatorNumber.replace(/\D/g, "");
  if (!details.eventName.trim()) errors.eventName = "Event name is required.";
  if (!details.purpose.trim()) errors.purpose = "Purpose is required.";
  if (!details.fromDate) errors.fromDate = "From date is required.";
  if (!details.toDate) errors.toDate = "To date is required.";
  else if (details.fromDate && details.toDate < details.fromDate) errors.toDate = "To date cannot be earlier than from date.";
  if (!details.venue) errors.venue = "Venue is required.";
  if (!details.coordinatorName.trim()) errors.coordinatorName = "Coordinator name is required.";
  if (!details.coordinatorNumber.trim()) errors.coordinatorNumber = "Coordinator number is required.";
  else if (coordinatorDigits.length < 10 || coordinatorDigits.length > 15) errors.coordinatorNumber = "Enter a valid 10–15 digit phone number.";
  return errors;
}

function EventDetailsFields({ details, setDetails, errors }: { details: EventDetails; setDetails: (details: EventDetails) => void; errors: Record<string, string> }) {
  const update = (key: keyof EventDetails, value: string) => setDetails({ ...details, [key]: value });
  return <div className="event-fields">
    <label className="field"><span>Event Name *</span><input className={errors.eventName ? "invalid" : ""} value={details.eventName} onChange={event => update("eventName", event.target.value)} placeholder="Enter event name" />{errors.eventName && <small className="field-error">{errors.eventName}</small>}</label>
    <label className="field"><span>Purpose *</span><input className={errors.purpose ? "invalid" : ""} list="bulk-event-purpose-options" value={details.purpose} onChange={event => update("purpose", event.target.value)} placeholder="Type or select event purpose" /><datalist id="bulk-event-purpose-options">{eventPurposes.map(item => <option key={item} value={item} />)}</datalist>{errors.purpose && <small className="field-error">{errors.purpose}</small>}</label>
    <label className="field"><span>From Date *</span><input className={errors.fromDate ? "invalid" : ""} type="date" value={details.fromDate} onChange={event => update("fromDate", event.target.value)} />{errors.fromDate && <small className="field-error">{errors.fromDate}</small>}</label>
    <label className="field"><span>To Date *</span><input className={errors.toDate ? "invalid" : ""} type="date" min={details.fromDate || undefined} value={details.toDate} onChange={event => update("toDate", event.target.value)} />{errors.toDate && <small className="field-error">{errors.toDate}</small>}</label>
    <label className="field"><span>Venue *</span><input className={errors.venue ? "invalid" : ""} list="bulk-event-venue-options" value={details.venue} onChange={event => update("venue", event.target.value)} placeholder="Type or select venue" /><datalist id="bulk-event-venue-options">{configuredVisitorAreas.map(area => <option key={area} value={area} />)}</datalist>{errors.venue && <small className="field-error">{errors.venue}</small>}</label>
    <label className="field"><span>Coordinator Name *</span><input className={errors.coordinatorName ? "invalid" : ""} value={details.coordinatorName} onChange={event => update("coordinatorName", event.target.value)} placeholder="Enter coordinator name" autoComplete="name" />{errors.coordinatorName && <small className="field-error">{errors.coordinatorName}</small>}</label>
    <label className="field"><span>Coordinator Number *</span><input className={errors.coordinatorNumber ? "invalid" : ""} type="tel" inputMode="numeric" value={details.coordinatorNumber} onChange={event => update("coordinatorNumber", event.target.value)} placeholder="Enter coordinator phone number" autoComplete="tel" />{errors.coordinatorNumber && <small className="field-error">{errors.coordinatorNumber}</small>}</label>
  </div>;
}

function inclusiveDuration(fromDate: string, toDate: string) {
  if (!fromDate || !toDate || toDate < fromDate) return "";
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const days = Math.round((Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / millisecondsPerDay) + 1;
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function passPhotoDataUrl(source: string) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 500;
      canvas.height = 600;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Unable to prepare the visitor photo."));
        return;
      }
      const imageRatio = image.width / image.height;
      const canvasRatio = canvas.width / canvas.height;
      const sourceWidth = imageRatio > canvasRatio ? image.height * canvasRatio : image.width;
      const sourceHeight = imageRatio > canvasRatio ? image.height : image.width / canvasRatio;
      const sourceX = (image.width - sourceWidth) / 2;
      const sourceY = (image.height - sourceHeight) / 2;
      context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    image.onerror = () => reject(new Error("Unable to load the visitor photo."));
    image.src = source;
  });
}

async function assetDataUrl(source: string) {
  const response = await fetch(source);
  if (!response.ok) throw new Error("Unable to load the college logo.");
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Unable to prepare the college logo."));
    reader.readAsDataURL(blob);
  });
}

async function downloadVisitorPassPdf(pass: VisitorPass) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const fromDate = pass.fromDate || pass.eventDate;
  const toDate = pass.toDate || pass.eventDate;
  const duration = inclusiveDuration(fromDate, toDate);
  const collegeLogo = await assetDataUrl("/srm-logo.png");

  pdf.setFillColor(21, 60, 114);
  pdf.rect(0, 0, pageWidth, 33, "F");
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(14, 4, 24, 25, 2, 2, "F");
  pdf.addImage(collegeLogo, "PNG", 16, 5, 20, 22);
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("SRM GROUP OF INSTITUTIONS", 44, 11);
  pdf.setFontSize(9);
  pdf.text("TRICHY", 44, 17);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(pass.entryType === "student" ? "STUDENT ENTRY PASS" : "VISITOR PASS", 44, 24);

  const photoWidth = 38;
  const photoHeight = 46;
  const photoX = (pageWidth - photoWidth) / 2;
  const photoY = 39;
  pdf.setDrawColor(210, 222, 238);
  pdf.setLineWidth(0.6);
  if (pass.photo) {
    const photo = await passPhotoDataUrl(pass.photo);
    pdf.addImage(photo, "JPEG", photoX, photoY, photoWidth, photoHeight);
    pdf.rect(photoX, photoY, photoWidth, photoHeight);
  } else {
    pdf.setFillColor(239, 244, 251);
    pdf.roundedRect(photoX, photoY, photoWidth, photoHeight, 3, 3, "FD");
    pdf.setTextColor(91, 110, 137);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("NO PHOTO", pageWidth / 2, photoY + 25, { align: "center" });
  }

  pdf.setTextColor(23, 36, 58);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(pass.visitorName, pageWidth / 2, 93, { align: "center" });
  pdf.setTextColor(37, 99, 235);
  pdf.setFontSize(9);
  pdf.text(pass.passNumber, pageWidth / 2, 100, { align: "center" });

  const details: Array<[string, string]> = [
    ["Visitor Name", pass.visitorName],
    ["Visitor Phone Number", pass.phone],
    ["Purpose", pass.purpose],
    ...(pass.eventName ? [["Event Name", pass.eventName] as [string, string]] : []),
    ["From Date", displayVisitDate(fromDate)],
    ["To Date", displayVisitDate(toDate)],
    ["Duration", duration],
    ["Accessible Blocks", pass.areas.join(", ")],
    ["Contact Name", pass.coordinatorName || "Not provided"],
    ["Contact Phone Number", pass.coordinatorNumber || "Not provided"],
    ["Issued Date & Time", displayPassTime(pass.createdAt)],
    ["Status", pass.status],
    ["Issued By", pass.supervisor],
  ];

  let y = 110;
  const cardX = 20;
  const cardWidth = pageWidth - 40;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(222, 230, 240);
  const rowHeights = details.map(([, value]) => Math.max(10, pdf.splitTextToSize(value, 91).length * 4 + 5));
  const cardHeight = rowHeights.reduce((total, height) => total + height, 0) + 8;
  pdf.roundedRect(cardX, y - 5, cardWidth, cardHeight, 3, 3, "FD");

  details.forEach(([label, value], index) => {
    const valueLines = pdf.splitTextToSize(value, 91);
    if (index > 0) {
      pdf.setDrawColor(229, 235, 243);
      pdf.line(cardX + 5, y - 4, cardX + cardWidth - 5, y - 4);
    }
    pdf.setTextColor(95, 109, 128);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(label, cardX + 6, y + 2);
    pdf.setTextColor(28, 44, 68);
    pdf.setFont("helvetica", "bold");
    pdf.text(valueLines, cardX + 69, y + 2);
    y += rowHeights[index];
  });

  pdf.setTextColor(108, 123, 145);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text("Present this pass at the authorized campus access point.", pageWidth / 2, 288, { align: "center" });
  const safeName = pass.visitorName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const pdfBlob = pdf.output("blob");
  void saveOrShareBlob(
    pdfBlob,
    `visitor-pass-${safeName || pass.passNumber.toLowerCase()}-${pass.passNumber}.pdf`,
    "application/pdf"
  );
}

export function VisitorPassForm({ createPass }: { createPass: (pass: VisitorPassDraft) => void }) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [phone, setPhone] = useState("");
  const [eventName, setEventName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [accessibleBlock, setAccessibleBlock] = useState("");
  const [coordinatorName, setCoordinatorName] = useState("");
  const [coordinatorNumber, setCoordinatorNumber] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const issuanceLocked = useRef(false);
  const duration = inclusiveDuration(fromDate, toDate);
  const selectedPurpose = purpose.trim();
  const showEventName = Boolean(selectedPurpose) && !["Parent / Guardian", "Delivery"].includes(selectedPurpose);
  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhoto(URL.createObjectURL(file));
  };
  const submit = () => {
    const nextErrors: Record<string, string> = {};
    const phoneDigits = phone.replace(/\D/g, "");
    const coordinatorDigits = coordinatorNumber.replace(/\D/g, "");
    if (!visitorName.trim()) nextErrors.visitorName = "Visitor name is required.";
    if (!phone.trim()) nextErrors.phone = "Visitor phone number is required.";
    else if (phoneDigits.length < 10 || phoneDigits.length > 15) nextErrors.phone = "Enter a valid 10–15 digit phone number.";
    if (!selectedPurpose) nextErrors.purpose = "Select or enter a purpose.";
    if (showEventName && !eventName.trim()) nextErrors.eventName = "Event name is required.";
    if (!fromDate) nextErrors.fromDate = "From date is required.";
    if (!toDate) nextErrors.toDate = "To date is required.";
    else if (fromDate && toDate < fromDate) nextErrors.toDate = "To date cannot be earlier than from date.";
    if (!accessibleBlock.trim()) nextErrors.areas = "Select or enter an accessible block.";
    if (!coordinatorName.trim()) nextErrors.coordinatorName = "Contact name is required.";
    if (coordinatorNumber.trim() && (coordinatorDigits.length < 10 || coordinatorDigits.length > 15)) nextErrors.coordinatorNumber = "Enter a valid 10–15 digit phone number.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || issuanceLocked.current) return;
    issuanceLocked.current = true;
    createPass({
      visitorName: visitorName.trim(),
      photo,
      eventName: showEventName ? eventName.trim() : "",
      purpose: selectedPurpose,
      eventDate: fromDate,
      fromDate,
      toDate,
      areas: [accessibleBlock.trim()],
      phone: phone.trim(),
      coordinatorName: coordinatorName.trim(),
      coordinatorNumber: coordinatorNumber.trim(),
    });
  };
  return <div className="visitor-form">
    <section className="pass-form-section">
      <div className="form-section-title"><span>1</span><div><strong>Person Photo</strong></div></div>
      <input className="hidden-file-input" ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={choosePhoto} />
      <input className="hidden-file-input" ref={uploadInput} type="file" accept="image/*" onChange={choosePhoto} />
      {photo ? <div className="photo-preview"><img src={photo} alt="Selected visitor" /><div><strong>Photo added</strong><span>Ready to save with this pass</span><div><button onClick={() => cameraInput.current?.click()}><RefreshCw size={14} />Retake</button><button onClick={() => uploadInput.current?.click()}><Upload size={14} />Replace</button></div></div></div> : <div className="photo-uploader"><div><ImagePlus size={29} /></div><strong>Add Photo</strong><span>Optional for visitor identification</span><div><button onClick={() => cameraInput.current?.click()}><Camera size={15} />Take photo</button><button onClick={() => uploadInput.current?.click()}><Upload size={15} />Upload</button></div></div>}
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>2</span><div><strong>Visitor Details</strong></div></div>
      <label className="field"><span>Visitor Name *</span><input className={errors.visitorName ? "invalid" : ""} value={visitorName} onChange={event => { setVisitorName(event.target.value); setErrors(current => ({ ...current, visitorName: "" })); }} placeholder="Enter visitor's full name" autoComplete="name" />{errors.visitorName && <small className="field-error">{errors.visitorName}</small>}</label>
      <label className="field"><span>Visitor Phone Number *</span><input className={errors.phone ? "invalid" : ""} type="tel" inputMode="numeric" value={phone} onChange={event => { setPhone(event.target.value); setErrors(current => ({ ...current, phone: "" })); }} placeholder="Enter visitor phone number" autoComplete="tel" />{errors.phone && <small className="field-error">{errors.phone}</small>}</label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>3</span><div><strong>Purpose</strong></div></div>
      <label className="field"><span>Purpose *</span><input className={errors.purpose ? "invalid" : ""} list="visitor-purpose-options" value={purpose} onChange={event => { setPurpose(event.target.value); setErrors(current => ({ ...current, purpose: "", eventName: "" })); }} placeholder="Type or select visitor purpose" /><datalist id="visitor-purpose-options">{["Event Attendee", "Guest Speaker", "Vendor", "Parent / Guardian", "Event Staff", "Official Meeting", "Delivery", "Other"].map(item => <option key={item} value={item} />)}</datalist>{errors.purpose && <small className="field-error">{errors.purpose}</small>}</label>
      {showEventName && <label className="field"><span>Event Name</span><input className={errors.eventName ? "invalid" : ""} value={eventName} onChange={event => { setEventName(event.target.value); setErrors(current => ({ ...current, eventName: "" })); }} placeholder="e.g. Annual College Tech Fest" />{errors.eventName && <small className="field-error">{errors.eventName}</small>}</label>}
      <label className="field"><span>From Date *</span><input className={errors.fromDate ? "invalid" : ""} type="date" value={fromDate} onChange={event => { const nextFromDate = event.target.value; setFromDate(nextFromDate); if (toDate && toDate < nextFromDate) setToDate(""); setErrors(current => ({ ...current, fromDate: "", toDate: "" })); }} placeholder="dd-mm-yyyy" />{errors.fromDate && <small className="field-error">{errors.fromDate}</small>}</label>
      <label className="field"><span>To Date *</span><input className={errors.toDate ? "invalid" : ""} type="date" min={fromDate || undefined} value={toDate} onChange={event => { setToDate(event.target.value); setErrors(current => ({ ...current, toDate: "" })); }} placeholder="dd-mm-yyyy" />{errors.toDate && <small className="field-error">{errors.toDate}</small>}</label>
      <label className="field duration-field"><span>Duration</span><input className="readonly-input" value={duration} placeholder="Calculated automatically" readOnly aria-live="polite" /></label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>4</span><div><strong>Accessible Blocks *</strong></div></div>
      <label className="field"><input className={errors.areas ? "invalid" : ""} list="visitor-block-options" value={accessibleBlock} onChange={event => { setAccessibleBlock(event.target.value); setErrors(current => ({ ...current, areas: "" })); }} placeholder="Type or select accessible block" aria-label="Accessible block" /><datalist id="visitor-block-options">{configuredVisitorAreas.map(area => <option key={area} value={area} />)}</datalist>{errors.areas && <small className="field-error">{errors.areas}</small>}</label>
    </section>
    <section className="pass-form-section">
      <div className="form-section-title"><span>5</span><div><strong>Contact Information</strong></div></div>
      <label className="field"><span>Contact Name *</span><input className={errors.coordinatorName ? "invalid" : ""} value={coordinatorName} onChange={event => { setCoordinatorName(event.target.value); setErrors(current => ({ ...current, coordinatorName: "" })); }} placeholder="Enter contact's name" autoComplete="name" />{errors.coordinatorName && <small className="field-error">{errors.coordinatorName}</small>}</label>
      <label className="field"><span>Contact Phone Number</span><input className={errors.coordinatorNumber ? "invalid" : ""} type="tel" inputMode="numeric" value={coordinatorNumber} onChange={event => { setCoordinatorNumber(event.target.value); setErrors(current => ({ ...current, coordinatorNumber: "" })); }} placeholder="Enter contact phone number" autoComplete="tel" />{errors.coordinatorNumber && <small className="field-error">{errors.coordinatorNumber}</small>}</label>
    </section>
    <Button onClick={submit} icon={<TicketCheck size={17} />}>Issue Visitor Pass</Button>
  </div>;
}

export function VisitorPassAction({ go, createPass, continueToBulk }: { go: (screen: Screen) => void; createPass: (pass: VisitorPassDraft) => void; continueToBulk: (details: EventDetails) => void }) {
  return <>
    <TopBar title="Visitor Pass Action" subtitle="Create visitor pass" back={() => go("home")} action={<button className="bulk-header-action" onClick={() => continueToBulk(blankEventDetails)}><Plus size={14} />Bulk Upload</button>} />
    <div className="page-content visitor-pass-page">
      <VisitorPassForm createPass={createPass} />
    </div>
  </>;
}

export function VisitorPassRecords({ passes, openPass, filters, setFilters }: { passes: VisitorPass[]; openPass: (pass: VisitorPass) => void; filters: VisitorPassFilters; setFilters: (filters: VisitorPassFilters) => void }) {
  const { query, status, eventDate } = filters;
  const filteredPasses = passes.filter(pass =>
    `${pass.eventName} ${pass.purpose}`.toLowerCase().includes(query.trim().toLowerCase())
    && (status === "All statuses" || pass.status === status)
    && (!eventDate || pass.eventDate === eventDate)
  );
  const resetFilters = () => {
    setFilters({ query: "", status: "All statuses", eventDate: "" });
  };
  return <>
    <TopBar title="Records" subtitle="Student entry and visitor pass management" />
    <div className="page-content pass-records-page">
      <div className="records-tab"><History size={15} /><strong>Issued Entries</strong><b>{passes.length}</b></div>
      <section className="filter-panel pass-record-filters">
        <div className="filter-panel-head"><div><strong>Filter Records</strong><span>Search and refine issued entries.</span></div><button onClick={resetFilters}>Reset</button></div>
        <label className="field"><span>Manual Search</span><div className="record-search-input"><Search size={15} /><input value={query} onChange={event => setFilters({ ...filters, query: event.target.value })} placeholder="Search by event name" /></div></label>
        <div className="filter-fields">
          <Field label="Pass Status"><select value={status} onChange={event => setFilters({ ...filters, status: event.target.value as "All statuses" | VisitorPassStatus })}><option>All statuses</option><option>Active</option><option>Expiring Soon</option><option>Cancelled</option></select></Field>
          <Field label="Event Date"><input type="date" value={eventDate} onChange={event => setFilters({ ...filters, eventDate: event.target.value })} /></Field>
        </div>
      </section>
      <div className="records-result-head"><div><strong>{filteredPasses.length}</strong><span>issued {filteredPasses.length === 1 ? "record" : "records"}</span></div></div>
      <div className="pass-record-table-wrap" role="region" aria-label="Issued student entries and visitor passes" tabIndex={0}>
        <table className="pass-record-table">
          <thead><tr><th>S.No</th><th>Student Name</th><th>Student No</th><th>Event Name</th><th>Venue</th><th>Event Date Range</th><th>Status</th><th>Issued Date &amp; Time</th><th>Action</th></tr></thead>
          <tbody>
            {filteredPasses.map((pass, index) => <tr key={pass.passNumber}>
              <td>{index + 1}</td>
              <td><span className="table-visitor">{pass.photo ? <img src={pass.photo} alt="" /> : <span className="table-avatar"><CircleUserRound size={17} /></span>}<strong>{pass.visitorName}</strong></span></td>
              <td><strong className="table-pass-number">{pass.studentNo || pass.passNumber}</strong></td>
              <td>{pass.eventName || "—"}</td>
              <td>{pass.areas[0] || "—"}</td>
              <td>{displayVisitDate(pass.fromDate || pass.eventDate)}{pass.toDate && pass.toDate !== pass.fromDate ? ` – ${displayVisitDate(pass.toDate)}` : ""}</td>
              <td><Status tone={passTone(pass.status)}>{pass.status}</Status></td>
              <td>{displayPassTime(pass.createdAt)}</td>
              <td><button className="table-view-button" onClick={() => openPass(pass)} aria-label={`View pass ${pass.passNumber} for ${pass.visitorName}`} title="View pass details"><Eye size={16} /></button></td>
            </tr>)}
            {filteredPasses.length === 0 && <tr><td className="table-empty-state" colSpan={9}><History size={25} /><strong>No records found</strong></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  </>;
}

const bulkTemplateColumns = ["Name", "Number", "Address", "Photo File Path"] as const;
const bulkUploadMaxBytes = 10 * 1024 * 1024;

type BulkStudentRecord = {
  id: number;
  name: string;
  studentNo: string;
  address: string;
  photoPath: string;
  photo: string;
  selected: boolean;
};

function bulkRecordErrors(record: BulkStudentRecord, records: BulkStudentRecord[]) {
  const errors: string[] = [];
  if (!record.name.trim()) errors.push("Name is required");
  if (!record.studentNo.trim()) errors.push("Number is required");
  if (!record.address.trim()) errors.push("Address is required");
  const duplicate = record.studentNo.trim() && records.some(item => item.id !== record.id && item.studentNo.trim().toLowerCase() === record.studentNo.trim().toLowerCase());
  if (duplicate) errors.push("Duplicate Number");
  return errors;
}

function downloadBulkTemplate() {
  const rows = [
    ["Ananya Krishnan", "23ECE0721", "12 Lake View Road, Chennai", "photos/ananya_krishnan.jpg"],
    ["Rahul Menon", "22CSE1048", "45 Park Street, Bengaluru", ""],
    ["Deepa Varma", "VIS-2048", "8 College Road, Kochi", "photos/deepa_varma.jpg"],
  ];
  const sheet = XLSX.utils.aoa_to_sheet([bulkTemplateColumns as any, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "student-list");
  const wbOut = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const wbBlob = new Blob([new Uint8Array(wbOut)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  void saveOrShareBlob(
    wbBlob,
    "CampusSecure_Student_Entry_Template.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
}

export function BulkVisitorPass({ go, initialEvent, issuePasses }: { go: (screen: Screen) => void; initialEvent: EventDetails; issuePasses: (passes: VisitorPassDraft[]) => VisitorPass[] }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"details" | "import" | "review" | "result">("details");
  const [eventDetails, setEventDetails] = useState<EventDetails>(initialEvent);
  const [eventErrors, setEventErrors] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [progress, setProgress] = useState<"File Selected" | "Reading Excel File" | "Validating Student Records" | "Import Complete" | "Import Failed">("File Selected");
  const [records, setRecords] = useState<BulkStudentRecord[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const issuanceLocked = useRef(false);
  const [issuedPasses, setIssuedPasses] = useState<VisitorPass[]>([]);

  const continueFromDetails = () => {
    const nextErrors = validateEventDetails(eventDetails);
    setEventErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      setStage("import");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const acceptFile = (selected?: File) => {
    if (!selected) return;
    const extension = selected.name.split(".").pop()?.toLowerCase();
    if (extension !== "xlsx") {
      setFile(null);
      setProgress("Import Failed");
      setFileError("Choose an Excel workbook in .xlsx format.");
      return;
    }
    if (selected.size > bulkUploadMaxBytes) {
      setFile(null);
      setProgress("Import Failed");
      setFileError(`The selected file exceeds ${bulkUploadMaxBytes / 1024 / 1024} MB.`);
      return;
    }
    setFile(selected);
    setRecords([]);
    setProgress("File Selected");
    setFileError("");
  };
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => acceptFile(event.target.files?.[0]);
  const importFile = async () => {
    if (!file) return;
    setProgress("Reading Excel File");
    setFileError("");
    try {
      if (file.size > MAX_EXCEL_FILE_BYTES) { throw new Error("Excel file exceeds 15 MB maximum limit."); }
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellFormula: false, cellHTML: false });
      const studentListSheetName = workbook.SheetNames.find(name => name.toLowerCase() === "student-list");
      const studentsSheetName = workbook.SheetNames.find(name => name.toLowerCase() === "students");
      const worksheetName = studentListSheetName ?? studentsSheetName;
      if (!worksheetName) throw new Error('The workbook must contain a worksheet named "student-list" or "Students".');
      const worksheet = workbook.Sheets[worksheetName];
      setProgress("Validating Student Records");
      const rows = XLSX.utils.sheet_to_json<(string | number)[]>(worksheet, { header: 1, defval: "", raw: false });
      const headers = (rows[0] ?? []).map(value => String(value).trim());
      const headersCorrect = headers.length === bulkTemplateColumns.length && bulkTemplateColumns.every((header, index) => headers[index] === header);
      if (!headersCorrect) throw new Error(`Incorrect column headers. Use exactly: ${bulkTemplateColumns.join(", ")}.`);
      const imported = rows.slice(1).filter(row => row.some(value => String(value).trim())).map((row, index) => ({
        id: index + 1,
        name: String(row[0] ?? "").trim(),
        studentNo: String(row[1] ?? "").trim(),
        address: String(row[2] ?? "").trim(),
        photoPath: String(row[3] ?? "").trim(),
        photo: "",
        selected: true,
      }));
      if (imported.length === 0) throw new Error("No student records were found in the workbook.");
      const normalized = imported.map(record => ({ ...record, selected: bulkRecordErrors(record, imported).length === 0 }));
      setRecords(normalized);
      setProgress("Import Complete");
      setStage("review");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setProgress("Import Failed");
      setFileError(error instanceof Error ? error.message : "The Excel file could not be read.");
    }
  };
  const updateRecord = (id: number, updates: Partial<BulkStudentRecord>) => setRecords(current => current.map(record => record.id === id ? { ...record, ...updates } : record));
  const validRecords = records.filter(record => bulkRecordErrors(record, records).length === 0);
  const invalidRecords = records.filter(record => bulkRecordErrors(record, records).length > 0);
  const selectedValidRecords = validRecords.filter(record => record.selected);
  const confirmIssue = () => {
    const nextEventErrors = validateEventDetails(eventDetails);
    if (issuanceLocked.current || selectedValidRecords.length === 0 || Object.keys(nextEventErrors).length > 0) return;
    issuanceLocked.current = true;
    setIssuing(true);
    const drafts: VisitorPassDraft[] = selectedValidRecords.map(record => ({
      visitorName: record.name,
      studentNo: record.studentNo,
      photo: record.photo,
      eventName: eventDetails.eventName.trim(),
      purpose: eventDetails.purpose.trim(),
      eventDate: eventDetails.fromDate,
      fromDate: eventDetails.fromDate,
      toDate: eventDetails.toDate,
      areas: [eventDetails.venue],
      phone: record.studentNo,
      coordinatorName: eventDetails.coordinatorName.trim(),
      coordinatorNumber: eventDetails.coordinatorNumber.trim(),
      entryType: "student",
    }));
    const created = issuePasses(drafts);
    setIssuedPasses(created);
    setConfirming(false);
    setStage("result");
    setIssuing(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const reset = () => {
    setStage("details");
    setFile(null);
    setRecords([]);
    setIssuedPasses([]);
    setFileError("");
    setProgress("File Selected");
    issuanceLocked.current = false;
    if (fileInput.current) fileInput.current.value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (stage === "result") {
    const failed = selectedValidRecords.length - issuedPasses.length;
    const skipped = records.length - selectedValidRecords.length;
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Processing complete" back={() => go("pass-records")} />
      <div className="page-content bulk-result-page">
        <div className="success-symbol compact-success"><Check size={34} /></div><Status tone="green">ISSUANCE COMPLETE</Status>
        <h1>Student entries processed</h1><p>Each successful entry has a unique identifier and actual issue timestamp.</p>
        <section className="bulk-result-grid"><div><span>Total Students</span><strong>{records.length}</strong></div><div className="success"><span>Successfully Issued</span><strong>{issuedPasses.length}</strong></div><div className="failure"><span>Failed Entries</span><strong>{failed}</strong></div><div><span>Skipped: Validation Errors</span><strong>{skipped}</strong></div></section>
        {skipped > 0 && <section className="bulk-result-note"><AlertTriangle size={17} /><p><strong>{skipped} student{skipped === 1 ? " was" : "s were"} skipped.</strong>Invalid or unselected records were not issued.</p></section>}
        <Button onClick={() => go("pass-records")} icon={<History size={17} />}>View Records</Button>
        <Button variant="secondary" onClick={reset} icon={<Plus size={17} />}>Create Another Bulk Entry</Button>
      </div>
    </>;
  }

  if (stage === "review") {
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Preview and validate" back={() => setStage("import")} />
      <div className="page-content bulk-review-page">
        <section className="bulk-file-summary"><div><FileSpreadsheet size={22} /></div><span><strong>{file?.name}</strong><small>{records.length} student records · Validation complete</small></span><Status tone={invalidRecords.length ? "amber" : "green"}>{invalidRecords.length ? "Needs review" : "All valid"}</Status></section>
        <div className="bulk-review-stats"><div><strong>{records.length}</strong><span>Total</span></div><div><strong>{validRecords.length}</strong><span>Valid</span></div><div><strong>{invalidRecords.length}</strong><span>Invalid</span></div><div><strong>{selectedValidRecords.length}</strong><span>Selected</span></div></div>
        <div className="bulk-review-heading"><div><span>IMPORT PREVIEW</span><strong>Review student records</strong></div></div>
        <div className="bulk-preview-table-wrap" role="region" aria-label="Imported student preview" tabIndex={0}><table className="bulk-preview-table"><thead><tr><th>S.No</th><th>Name</th><th>Number</th><th>Address</th><th>Photo</th><th>Validation Status</th></tr></thead><tbody>{records.map(record => {
          const errors = bulkRecordErrors(record, records);
          const valid = errors.length === 0;
          return <tr key={record.id} className={valid ? "" : "invalid"}><td>{record.id}</td><td><input value={record.name} aria-label={`Name row ${record.id}`} onChange={event => updateRecord(record.id, { name: event.target.value })} /></td><td><input value={record.studentNo} aria-label={`Number row ${record.id}`} onChange={event => updateRecord(record.id, { studentNo: event.target.value })} /></td><td><input value={record.address} aria-label={`Address row ${record.id}`} onChange={event => updateRecord(record.id, { address: event.target.value })} /></td><td>{record.photo ? <img src={record.photo} alt={record.name} /> : <span className="table-avatar"><CircleUserRound size={17} /></span>}<small>{record.photoPath || "Default avatar"}</small></td><td><Status tone={valid ? "green" : "red"}>{valid ? "Valid" : errors[0]}</Status>{valid && <label className="bulk-row-select"><input type="checkbox" checked={record.selected} onChange={() => updateRecord(record.id, { selected: !record.selected })} />Include</label>}</td></tr>;
        })}</tbody></table></div>
        {invalidRecords.length > 0 && <section className="bulk-validation-note"><AlertTriangle size={17} /><p><strong>Invalid records cannot be issued.</strong>Correct highlighted names or student numbers here, or upload a corrected file.</p></section>}
        <section className="bulk-event-summary"><strong>Event Summary</strong><dl><div><dt>Event</dt><dd>{eventDetails.eventName}</dd></div><div><dt>Purpose</dt><dd>{eventDetails.purpose}</dd></div><div><dt>Date Range</dt><dd>{displayVisitDate(eventDetails.fromDate)} – {displayVisitDate(eventDetails.toDate)}</dd></div><div><dt>Venue</dt><dd>{eventDetails.venue}</dd></div><div><dt>Coordinator</dt><dd>{eventDetails.coordinatorName} · {eventDetails.coordinatorNumber}</dd></div></dl></section>
        <section className="bulk-issue-panel"><div><strong>{selectedValidRecords.length} Valid Students</strong><span>{invalidRecords.length} invalid record{invalidRecords.length === 1 ? "" : "s"}</span></div><Button disabled={selectedValidRecords.length === 0} onClick={() => setConfirming(true)} icon={<TicketCheck size={17} />}>Review Confirmation</Button></section>
      </div>
      {confirming && <div className="dialog-backdrop"><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-dialog-title"><div className="dialog-icon"><TicketCheck size={23} /></div><h2 id="bulk-dialog-title">Confirm Bulk Student Entry</h2><p>No entries will be issued until you confirm.</p><div className="dialog-summary"><strong>{eventDetails.eventName}</strong><span>{eventDetails.purpose} · {eventDetails.venue}</span><span>{displayVisitDate(eventDetails.fromDate)} – {displayVisitDate(eventDetails.toDate)}</span><span>{eventDetails.coordinatorName} · {eventDetails.coordinatorNumber}</span><small>Total {records.length} · Valid {validRecords.length} · Invalid {invalidRecords.length}</small></div><div className="dialog-actions three"><Button variant="secondary" onClick={() => setConfirming(false)}>Back</Button><Button variant="danger" onClick={() => { setConfirming(false); go("visitor-pass"); }}>Cancel</Button><Button onClick={confirmIssue} disabled={issuing}>{issuing ? "Issuing..." : "Confirm"}</Button></div></section></div>}
    </>;
  }

  if (stage === "import") {
    const fileSize = file ? file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${(file.size / 1024).toFixed(1)} KB` : "";
    return <>
      <TopBar title="Bulk Student Entry" subtitle="Download and upload Excel" back={() => setStage("details")} />
      <div className="page-content bulk-import-page">
        <div className="workflow-steps"><span className="done"><Check size={12} />Event Details</span><span className="active">2 Excel Import</span><span>3 Confirm</span></div>
        <section className="bulk-import-card"><div className="bulk-section-icon excel"><FileSpreadsheet size={24} /></div><div><h2>Student-list Template</h2><p>Contains Name, Number, Address, and Photo File Path. Event details are not repeated in Excel.</p></div><Button variant="secondary" onClick={downloadBulkTemplate} icon={<Download size={17} />}>Download Sample Excel</Button></section>
        <section className="bulk-upload-card" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); acceptFile(event.dataTransfer.files?.[0]); }}>
          <input className="hidden-file-input" ref={fileInput} type="file" accept=".xlsx" onChange={chooseFile} />
          {!file ? <><div className="bulk-section-icon"><Upload size={24} /></div><h2>Upload Excel</h2><p>Upload the completed Excel file containing student names, student numbers, and optional photo paths.</p><button className="bulk-browse-button" onClick={() => fileInput.current?.click()}><Upload size={15} />Upload Excel</button><small>Tap Upload Excel to choose a file from your device · .xlsx only · Maximum {bulkUploadMaxBytes / 1024 / 1024} MB</small></> : <div className="bulk-selected-file"><div><FileSpreadsheet size={23} /></div><span><strong>{file.name}</strong><small>{fileSize} · {progress}</small></span><Status tone={progress === "Import Failed" ? "red" : progress === "Import Complete" ? "green" : "blue"}>{progress}</Status></div>}
          {fileError && <div className="bulk-file-error"><AlertTriangle size={14} />{fileError}</div>}
        </section>
        {file && <div className="bulk-file-actions"><Button variant="secondary" onClick={() => fileInput.current?.click()} icon={<RefreshCw size={16} />}>Replace File</Button><Button onClick={importFile} disabled={progress === "Reading Excel File" || progress === "Validating Student Records"} icon={<FileSpreadsheet size={17} />}>{progress === "Reading Excel File" || progress === "Validating Student Records" ? progress : "Import Students"}</Button></div>}
      </div>
    </>;
  }

  return <>
    <TopBar title="Bulk Student Entry" subtitle="Step 1 of 3 · Event details" back={() => go("visitor-pass")} />
    <div className="page-content bulk-import-page">
      <div className="workflow-steps"><span className="active">1 Event Details</span><span>2 Excel Import</span><span>3 Confirm</span></div>
      <section className="pass-form-section"><div className="form-section-title"><span>1</span><div><strong>Enter Event Details</strong><small>Required before importing students</small></div></div><EventDetailsFields details={eventDetails} setDetails={next => { setEventDetails(next); setEventErrors({}); }} errors={eventErrors} /></section>
      <Button onClick={continueFromDetails} icon={<ChevronRight size={17} />}>Continue to Excel Import</Button>
    </div>
  </>;
}

export function VisitorPassDetails({ pass, title = "Visitor Pass Details", subtitle = "Saved visitor pass", back, cancelPass }: { pass: VisitorPass; title?: string; subtitle?: string; back: () => void; cancelPass: (pass: VisitorPass, reason: string) => void }) {
  const [showCancel, setShowCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fromDate = pass.fromDate || pass.eventDate;
  const toDate = pass.toDate || pass.eventDate;
  const downloadPass = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadVisitorPassPdf(pass);
    } catch {
      window.alert("The visitor pass PDF could not be created. Please try again.");
    } finally {
      setDownloading(false);
    }
  };
  const confirmCancellation = () => {
    if (!reason.trim()) {
      setReasonError(true);
      return;
    }
    cancelPass(pass, reason.trim());
    setShowCancel(false);
    setCancelledNotice(true);
  };
  return <>
    <TopBar title={title} subtitle={subtitle} back={back} action={<button className="bulk-header-action" onClick={downloadPass} disabled={downloading}><Download size={14} />{downloading ? "Preparing" : "Download PDF"}</button>} />
    <div className="page-content pass-detail-page">
      {cancelledNotice && <div className="cancellation-confirmation" role="status"><Check size={15} />Visitor pass cancelled successfully. The complete record remains available in Records.</div>}
      <section className="pass-detail-head">
        {pass.photo ? <img src={pass.photo} alt={pass.entryType === "student" ? "Student" : "Visitor"} /> : <div className="pass-photo-placeholder"><CircleUserRound size={35} /></div>}
        <div><span>{pass.entryType === "student" ? "STUDENT ENTRY" : "VISITOR PASS"}</span><h1>{pass.visitorName}</h1><p>{pass.studentNo || pass.passNumber} · Issued by {pass.supervisor}</p></div>
        <Status tone={passTone(pass.status)}>{pass.status}</Status>
      </section>
      <section className="info-card pass-information"><div className="card-kicker"><img src="/srm-logo.png" alt="" className="kicker-emblem" /><TicketCheck size={15} />SRM CAMPUS SECURE · PASS INFORMATION</div><dl>
        <div><dt>{pass.entryType === "student" ? "Student Name" : "Visitor Name"}</dt><dd>{pass.visitorName}</dd></div><div><dt>{pass.entryType === "student" ? "Entry Number" : "Pass Number"}</dt><dd>{pass.passNumber}</dd></div>
        <div><dt>{pass.entryType === "student" ? "Student No" : "Visitor Phone Number"}</dt><dd>{pass.studentNo || pass.phone}</dd></div>
        <div><dt>Purpose</dt><dd>{pass.purpose}</dd></div>
        {pass.eventName && <div><dt>Event Name</dt><dd>{pass.eventName}</dd></div>}
        <div><dt>From Date</dt><dd>{displayVisitDate(fromDate)}</dd></div>
        <div><dt>To Date</dt><dd>{displayVisitDate(toDate)}</dd></div>
        <div><dt>Duration</dt><dd>{inclusiveDuration(fromDate, toDate)}</dd></div>
        <div className="areas-detail"><dt>{pass.entryType === "student" ? "Venue" : "Accessible Blocks"}</dt><dd>{pass.areas.map(area => <span key={area}>{area}</span>)}</dd></div>
        <div><dt>Contact Name</dt><dd>{pass.coordinatorName || "Not provided"}</dd></div>
        <div><dt>Contact Phone Number</dt><dd>{pass.coordinatorNumber || "Not provided"}</dd></div>
        <div><dt>Issued Date &amp; Time</dt><dd>{displayPassTime(pass.createdAt)}</dd></div>
        <div><dt>Current Status</dt><dd><Status tone={passTone(pass.status)}>{pass.status}</Status></dd></div>
      </dl></section>
      {(pass.status === "Cancelled" || pass.status === "Revoked") && <section className="info-card cancellation-details"><div className="card-kicker"><ShieldAlert size={15} />{pass.status === "Revoked" ? "REVOCATION DETAILS" : "CANCELLATION DETAILS"}</div><dl><div><dt>Reason</dt><dd>{pass.cancellationReason}</dd></div><div><dt>{pass.status === "Revoked" ? "Revoked On" : "Cancelled On"}</dt><dd>{pass.cancelledAt && displayPassTime(pass.cancelledAt)}</dd></div><div><dt>{pass.status === "Revoked" ? "Revoked By" : "Cancelled By"}</dt><dd>{pass.cancelledBy} · {pass.cancelledByNumber}</dd></div><div><dt>Original Issuance</dt><dd>{displayPassTime(pass.createdAt)}</dd></div></dl></section>}
      {pass.status !== "Cancelled" && pass.status !== "Revoked" && <Button variant="danger" onClick={() => setShowCancel(true)} icon={<ShieldAlert size={17} />}>Cancel Pass</Button>}
    </div>
    {showCancel && <div className="dialog-backdrop"><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-pass-title"><div className="dialog-icon danger"><ShieldAlert size={23} /></div><h2 id="cancel-pass-title">Cancel Visitor Pass</h2><p>This pass will no longer be valid for entry. Its original issuance details will remain in Records.</p><div className="dialog-summary"><strong>{pass.visitorName}</strong><span>{pass.passNumber} · {pass.eventName || pass.purpose}</span><small>Current status: {pass.status}</small></div><label className="field"><span>Cancellation Reason *</span><textarea className={reasonError ? "invalid" : ""} value={reason} onChange={event => { setReason(event.target.value); setReasonError(false); }} rows={3} placeholder="Enter the reason for cancelling this pass" />{reasonError && <small className="field-error">A cancellation reason is required.</small>}</label><div className="dialog-actions"><Button variant="secondary" onClick={() => { setShowCancel(false); setReasonError(false); }}>Keep Pass</Button><Button variant="danger" onClick={confirmCancellation}>Confirm</Button></div></section></div>}
  </>;
}

export function AccessNotifications({ passes, unread, setUnread, openPass, back }: { passes: VisitorPass[]; unread: string[]; setUnread: (value: string[]) => void; openPass: (pass: VisitorPass) => void; back: () => void }) {
  const newestPass = passes[0];
  const expiringPass = passes.find(pass => pass.status === "Expiring Soon") ?? newestPass;
  const cancelledPass = passes.find(pass => pass.status === "Cancelled") ?? newestPass;
  const notifications = [
    { id: "created", title: "Visitor pass created", passNumber: newestPass?.passNumber, date: "Today · 11:20 AM", status: newestPass?.status ?? "Active" },
    { id: "expiring", title: "Visitor pass expiring soon", passNumber: expiringPass?.passNumber, date: "Today · 10:45 AM", status: expiringPass?.status ?? "Expiring Soon" },
    { id: "cancelled", title: "Visitor pass cancelled", passNumber: cancelledPass?.passNumber, date: "Today · 10:10 AM", status: cancelledPass?.status ?? "Cancelled" },
  ];
  const openNotification = (item: typeof notifications[number]) => {
    setUnread(unread.filter(id => id !== item.id));
    const pass = passes.find(record => record.passNumber === item.passNumber);
    if (pass) openPass(pass);
  };
  return <>
    <TopBar title="Notifications" subtitle="Visitor pass updates" back={back} action={<button className="text-action" onClick={() => setUnread([])}>Mark all read</button>} />
    <div className="page-content">
      <div className="notification-legend"><span><i />Unread</span><strong>{unread.length} new</strong></div>
      <div className="access-notification-list">{notifications.map(item => <button key={item.id} className={unread.includes(item.id) ? "unread" : ""} onClick={() => openNotification(item)}>
        <span className="alert-symbol blue-bg"><TicketCheck size={20} /></span><span><small>{item.title.toUpperCase()}</small><strong>{item.passNumber}</strong><time>{item.date}</time></span><Status tone={passTone(item.status as VisitorPassStatus)}>{item.status}</Status><ChevronRight size={16} />
      </button>)}</div>
    </div>
  </>;
}

