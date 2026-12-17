import type { ReactNode } from "react";
import {
  BarChart3,
  Building2,
  HeartHandshake,
  IdCard,
  ShieldAlert,
  ShieldCheck,
  TicketCheck,
  UserCog,
  Users,
} from "lucide-react";
import type { Role } from "../types";
import { CANONICAL_INSTITUTIONS, DEFAULT_INSTITUTION } from "../config/institutions";

export const roleMeta: Record<
  Role,
  {
    label: string;
    name: string;
    initials: string;
    scope: string;
    guardNumber?: string;
    supervisorNumber?: string;
    phoneNumber?: string;
  }
> = {
  security: {
    label: "Security",
    name: "Arun Kumar",
    initials: "AK",
    scope: `Main Gate · ${DEFAULT_INSTITUTION}`,
    guardNumber: "GRD-B-0017",
    phoneNumber: "1234567890",
  },
  warden: {
    label: "Warden",
    name: "Lakshmi Iyer",
    initials: "LI",
    scope: `Bharathi Hostel · ${DEFAULT_INSTITUTION}`,
    guardNumber: "WRD-B-0011",
    phoneNumber: "1234567895",
  },
  staff: {
    label: "Staff",
    name: "Vijay Nair",
    initials: "VN",
    scope: `Block A · ${DEFAULT_INSTITUTION}`,
    phoneNumber: "1234567896",
  },
  supervisor: {
    label: "Campus Supervisor",
    name: "Meera Nair",
    initials: "MN",
    scope: DEFAULT_INSTITUTION,
    supervisorNumber: "SUP-B-0004",
    phoneNumber: "1234567891",
  },
  "access-supervisor": {
    label: "Access Supervisor",
    name: "Arun Sharma",
    initials: "AS",
    scope: `Main Gate · ${DEFAULT_INSTITUTION}`,
    supervisorNumber: "ACS-B-0012",
    phoneNumber: "1234567897",
  },
  students: {
    label: "Student Affairs",
    name: "Daniel Thomas",
    initials: "DT",
    scope: `${DEFAULT_INSTITUTION} · Students`,
    phoneNumber: "1234567898",
  },
  welfare: {
    label: "Student Welfare",
    name: "Dr. Kavitha Rao",
    initials: "KR",
    scope: `${DEFAULT_INSTITUTION} · Blockwise student logs`,
    phoneNumber: "1234567899",
  },
  admin: {
    label: "Super admin",
    name: "Avery Williams",
    initials: "AW",
    scope: "All 12 Institutions",
    phoneNumber: "1234567894",
  },
  cso: {
    label: "Chief Security Officer",
    name: "Rohan Mehta",
    initials: "RM",
    scope: DEFAULT_INSTITUTION,
    supervisorNumber: "CSO-0001",
    phoneNumber: "1234567892",
  },
  manager: {
    label: "Institute Manager",
    name: "Priya Raman",
    initials: "PR",
    scope: DEFAULT_INSTITUTION,
    phoneNumber: "1234567893",
  },
};

export const roleIcons: Record<Role, ReactNode> = {
  security: <ShieldCheck size={21} />,
  warden: <ShieldCheck size={21} />,
  staff: <IdCard size={21} />,
  supervisor: <UserCog size={21} />,
  "access-supervisor": <TicketCheck size={21} />,
  students: <Users size={21} />,
  welfare: <HeartHandshake size={21} />,
  admin: <BarChart3 size={21} />,
  cso: <ShieldAlert size={21} />,
  manager: <Building2 size={21} />,
};

export const institutions: string[] = [...CANONICAL_INSTITUTIONS];

export const adminPortalDesignations = [
  "Security",
  "Campus Supervisor",
  "CSO",
  "Student Welfare",
  "Hostel Warden",
  "Institute Manager",
] as const;

export const usesMailIdForDesignation = (designation: string) =>
  designation !== "Security" && designation !== "Campus Supervisor";
