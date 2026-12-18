import sys
import os
import json
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../backend")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.core.database import SessionLocal, Base, engine
from app.core.security import get_password_hash
from app.models.institution import Institution
from app.models.user import User
from app.models.student import Student, AccommodationHistory
from app.models.staff import Staff
from app.models.guard import SecurityGuard, Supervisor
from app.models.visitor_pass import VisitorPass
from app.models.access_log import AccessLog
from app.models.notification import Notification
from app.models.biometric import BiometricTemplate
from app.models.report import Report, ReportHistory
from app.models.manager_request import ManagerRequest
from app.models.audit_log import AuditLog


def seed_database():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    # Load enrolled real embeddings if available
    enrolled_embeddings = {}
    embeddings_file = os.path.abspath(os.path.join(os.path.dirname(__file__), "../public/faces/enrolled_embeddings.json"))
    if os.path.exists(embeddings_file):
        try:
            with open(embeddings_file, "r") as f:
                enrolled_embeddings = json.load(f)
        except Exception as e:
            print(f"[Seed] Warning: could not load enrolled embeddings: {e}")

    try:
        # 1. Institutions
        inst = db.query(Institution).filter((Institution.short_code == "SRMTRICHY") | (Institution.short_code == "TSRMMCHRC")).first()
        if not inst:
            inst = Institution(
                name="SRM GROUP OF INSTITUTIONS TRICHY",
                short_code="SRMTRICHY",
                campus_code="SRM-TRICHY-01",
                address="SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
            )
            db.add(inst)
            db.commit()
            db.refresh(inst)
            print("[Seed] Created Institution: SRMTRICHY")

        inst_eec = db.query(Institution).filter(Institution.short_code == "EEC").first()
        if not inst_eec:
            inst_eec = Institution(
                name="Easwari Engineering College",
                short_code="EEC",
                campus_code="SRM-EASWARI-01",
                address="Bharathi Salai, Ramapuram, Chennai, Tamil Nadu 600089",
            )
            db.add(inst_eec)
            db.commit()
            db.refresh(inst_eec)
            print("[Seed] Created Institution: EEC")

        # 2. Users (all 10 roles with password '12345')
        demo_users = [
            ("security", "G. Selvam", "security", "security@srmtrichy.edu.in", "9876543210"),
            ("warden", "Dr. K. Raman", "warden", "warden@srmtrichy.edu.in", "9876543211"),
            ("staff", "Prof. S. Venkatesh", "staff", "venkatesh.s@srmtrichy.edu.in", "9876543212"),
            ("supervisor", "M. Rajesh", "supervisor", "supervisor@srmtrichy.edu.in", "9876543213"),
            ("access", "P. Anitha", "access-supervisor", "access.admin@srmtrichy.edu.in", "9876543214"),
            ("access-supervisor", "P. Anitha", "access-supervisor", "access.sup@srmtrichy.edu.in", "9876543215"),
            ("students", "Dr. V. Meenakshi", "students", "studentaffairs@srmtrichy.edu.in", "9876543216"),
            ("welfare", "Dr. R. Karthik", "welfare", "welfare@srmtrichy.edu.in", "9876543217"),
            ("admin", "A. Balaji", "admin", "admin@srmtrichy.edu.in", "9876543218"),
            ("cso", "Col. R. Sundaram", "cso", "cso@srmtrichy.edu.in", "9876543219"),
            ("manager", "Dr. M. Senthil", "manager", "manager@srmtrichy.edu.in", "9876543220"),
        ]

        hashed_demo_pw = get_password_hash("12345")
        for username, full_name, role, email, phone in demo_users:
            existing = db.query(User).filter(User.username == username).first()
            if not existing:
                u = User(
                    username=username,
                    full_name=full_name,
                    role=role,
                    email=email,
                    phone=phone,
                    hashed_password=hashed_demo_pw,
                    institution_id=inst.id,
                )
                db.add(u)
                print(f"[Seed] Created User: {username} ({role})")
        db.commit()

        # 3. Supervisors & Security Guards
        sup = db.query(Supervisor).filter(Supervisor.supervisor_code == "SUP-01").first()
        if not sup:
            sup = Supervisor(
                supervisor_code="SUP-01",
                name="M. Rajesh",
                department="Campus Security & Safety",
                assigned_zone="Zone A - North Campus & Main Gates",
                phone="9876543213",
            )
            db.add(sup)
            db.commit()
            db.refresh(sup)
            print("[Seed] Created Supervisor: SUP-01")

        guards_data = [
            ("SG-101", "G. Selvam", "9876543210", "Gate 1 Main Entrance", "Morning Shift", "08:00 AM", "04:00 PM", "On Duty"),
            ("SG-102", "P. Murugan", "9876543221", "Gate 2 Hospital Entrance", "Morning Shift", "08:00 AM", "04:00 PM", "On Duty"),
            ("SG-103", "K. Suresh", "9876543222", "Hostel Gate North", "Evening Shift", "04:00 PM", "12:00 AM", "On Duty"),
            ("SG-104", "V. Anbarasu", "9876543223", "Library & Admin Gate", "General Shift", "09:00 AM", "05:00 PM", "On Duty"),
        ]
        for g_code, name, phone, gate, shift, start_t, end_t, status in guards_data:
            existing_g = db.query(SecurityGuard).filter(SecurityGuard.guard_code == g_code).first()
            if not existing_g:
                g = SecurityGuard(
                    guard_code=g_code,
                    name=name,
                    phone=phone,
                    current_gate=gate,
                    shift_name=shift,
                    shift_start=start_t,
                    shift_end=end_t,
                    status=status,
                    assigned_supervisor_id=sup.id,
                )
                db.add(g)
                print(f"[Seed] Created Guard: {g_code} - {name}")
        db.commit()

        # 4. Students
        students_data = [
            ("23MED0412", "Sur", "SU", "18-05-2005", "General Medicine & Surgery", "II Year", "2023 - 2028", "Hostel", "Bharathi Hostel", "B-204", None, None, None, "/faces/sur_crop.jpg", inst.id),
            ("23AHS0185", "Mon", "MO", "12-09-2005", "Medical Laboratory Technology", "II Year", "2023 - 2027", "Day Scholar", None, None, "Route M-14", "Trichy Central Junction", None, "/faces/mon_crop.jpg", inst.id),
            ("22ECE0531", "Mith", "MI", "04-07-2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Cauvery Hostel", "C-312", None, None, None, "/faces/mith_crop.jpg", inst.id),
            ("22CSE0789", "Thiru", "TH", "29-01-2004", "Computer Science & Engineering", "III Year", "2022 - 2026", "Day Scholar", None, None, None, None, "TN-09-BK-4421", "/faces/thiru_crop.jpg", inst.id),
            ("22MBBS041", "Kavitha R", "KR", "14-05-2004", "MBBS", "III Year", "2022 - 2027", "Hostel", "Kaveri Hostel", "304", None, None, None, None, inst.id),
            ("23ECE0721", "Ananya Krishnan", "AK", "22-08-2005", "Electronics & Communication", "II Year", "2023 - 2027", "Day Scholar", None, None, "Route 12", "Central Bus Stand", None, None, inst.id),
            ("22CSE1048", "Rahul Menon", "RM", "10-11-2003", "Computer Science & Engg", "III Year", "2022 - 2026", "Day Scholar", None, None, None, None, "TN-45-AZ-9988", None, inst.id),
            ("21BPT019", "Mohammed Farhan", "MF", "05-02-2003", "Physiotherapy", "IV Year", "2021 - 2025", "Hostel", "Ponni Hostel", "112", None, None, None, None, inst.id),
            ("24NUR005", "Pooja Sundaram", "PS", "18-09-2006", "B.Sc Nursing", "I Year", "2024 - 2028", "Hostel", "Kaveri Hostel", "208", None, None, None, None, inst.id),
            # Enrolled Students from Student_Details.docx (Easwari Engineering College)
            ("22ECE1001", "Dummy Student 1", "D1", "10 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Cauvery Hostel", "C-207", None, None, None, "/faces/student_details/22ECE1001_crop.jpg", inst_eec.id),
            ("22ECE1002", "Dummy Student 2", "D2", "11 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Ganga Hostel", "G-214", None, None, None, "/faces/student_details/22ECE1002_crop.jpg", inst_eec.id),
            ("22ECE1003", "Dummy Student 3", "D3", "12 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Day Scholar", None, None, "Route E-01", "Ramapuram Junction", None, "/faces/student_details/22ECE1003_crop.jpg", inst_eec.id),
            ("22ECE1004", "Dummy Student 4", "D4", "13 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Ganga Hostel", "G-228", None, None, None, "/faces/student_details/22ECE1004_crop.jpg", inst_eec.id),
            ("22ECE1005", "Dummy Student 5", "D5", "14 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Cauvery Hostel", "C-235", None, None, None, "/faces/student_details/22ECE1005_crop.jpg", inst_eec.id),
            ("22ECE1006", "Dummy Student 6", "D6", "15 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Day Scholar", None, None, "Route E-02", "Porur Roundabout", None, "/faces/student_details/22ECE1006_crop.jpg", inst_eec.id),
            ("22ECE1007", "Dummy Student 7", "D7", "16 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Cauvery Hostel", "C-249", None, None, None, "/faces/student_details/22ECE1007_crop.jpg", inst_eec.id),
            ("22ECE1008", "Dummy Student 8", "D8", "17 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Ganga Hostel", "G-256", None, None, None, "/faces/student_details/22ECE1008_crop.jpg", inst_eec.id),
            ("22ECE1009", "Dummy Student 9", "D9", "18 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Day Scholar", None, None, "Route E-03", "Guindy Bus Terminus", None, "/faces/student_details/22ECE1009_crop.jpg", inst_eec.id),
            ("22ECE1010", "Dummy Student 10", "D10", "19 June 2004", "Electronics & Communication", "III Year", "2022 - 2026", "Hostel", "Ganga Hostel", "G-270", None, None, None, "/faces/student_details/22ECE1010_crop.jpg", inst_eec.id),
        ]
        student_extra_meta = {
            "23MED0412": ("+91 98765 12041", "Bharathi Hostel, SRM Nagar, Irungalur, Trichy", "14 Anna Nagar East, Madurai, Tamil Nadu 625020", "Block B", None),
            "23AHS0185": ("+91 98765 12185", "42 Rockfort Colony, Cantonment, Trichy 620001", "42 Rockfort Colony, Cantonment, Trichy 620001", None, None),
            "22ECE0531": ("+91 98765 12531", "Cauvery Hostel, SRM Campus, Trichy", "88 Gandhi Puram 3rd Street, Coimbatore 641012", "Block C", None),
            "22CSE0789": ("+91 98765 12789", "19 Mount Poonamallee Rd, Ramapuram, Chennai 600089", "19 Mount Poonamallee Rd, Ramapuram, Chennai 600089", None, "Two Wheeler"),
            "22MBBS041": ("+91 98765 12042", "Kaveri Hostel, SRM Campus, Irungalur, Trichy", "75 Race Course Road, Salem, Tamil Nadu 636001", "Block A", None),
            "23ECE0721": ("+91 98765 12721", "118 Thillai Nagar 5th Cross, Trichy 620018", "118 Thillai Nagar 5th Cross, Trichy 620018", None, None),
            "22CSE1048": ("+91 98765 12048", "24 K.K. Nagar Main Road, Trichy 620021", "52 MG Road, Ernakulam, Kochi, Kerala 682016", None, "Four Wheeler"),
            "21BPT019": ("+91 98765 12019", "Ponni Hostel, SRM Campus, Irungalur, Trichy", "11 Heritage Enclave, Tirunelveli 627002", "Block A", None),
            "24NUR005": ("+91 98765 12005", "Kaveri Hostel, SRM Campus, Irungalur, Trichy", "209 East Car Street, Thanjavur 613001", "Block B", None),
        }

        for reg_no, name, init, dob, dept, yr, batch, res_type, h_name, room, b_route, b_point, veh, photo, i_id in students_data:
            existing_s = db.query(Student).filter(Student.register_number == reg_no).first()
            # Genuine embedding if enrolled, else deterministic fallback
            if reg_no in enrolled_embeddings:
                emb_vec = enrolled_embeddings[reg_no]
            elif name in enrolled_embeddings:
                emb_vec = enrolled_embeddings[name]
            else:
                emb_vec = [float((hash(reg_no + str(i)) % 1000) / 1000.0) for i in range(128)]

            phone, local_addr, perm_addr, h_block, veh_type = student_extra_meta.get(
                reg_no,
                (
                    f"+91 98400 {abs(hash(reg_no)) % 90000 + 10000}",
                    f"{h_name or 'SRM Enclave'}, Irungalur, Trichy 621105",
                    f"18 Cross Street, Chennai, Tamil Nadu 600089",
                    "Block C" if res_type == "Hostel" else None,
                    "Two Wheeler" if veh else None,
                ),
            )
            transport_type = "College Bus" if b_route else ("Own Vehicle" if veh else None)

            if not existing_s:
                s = Student(
                    register_number=reg_no,
                    name=name,
                    initials=init,
                    date_of_birth=dob,
                    department=dept,
                    year_roman=yr,
                    batch=batch,
                    residence_type=res_type,
                    hostel_name=h_name,
                    hostel_block=h_block,
                    room_number=room,
                    bus_route=b_route,
                    bus_boarding_point=b_point,
                    vehicle_number=veh,
                    vehicle_type=veh_type,
                    transportation_type=transport_type,
                    phone_number=phone,
                    contact_number=phone,
                    local_address=local_addr,
                    permanent_address=perm_addr,
                    residential_address=local_addr,
                    accommodation_notes=f"{res_type} record verified for {yr}",
                    photo_url=photo,
                    institution_id=i_id,
                    face_embedding=json.dumps(emb_vec),
                    is_active=True,
                )
                db.add(s)
                print(f"[Seed] Created Student: {reg_no} - {name}")
            else:
                # Update existing student record with verified embedding, photo & addresses
                existing_s.face_embedding = json.dumps(emb_vec)
                existing_s.is_active = True
                existing_s.institution_id = i_id
                if not existing_s.local_address:
                    existing_s.local_address = local_addr
                if not existing_s.permanent_address:
                    existing_s.permanent_address = perm_addr
                if not existing_s.residential_address:
                    existing_s.residential_address = local_addr
                if not existing_s.phone_number:
                    existing_s.phone_number = phone
                if not existing_s.contact_number:
                    existing_s.contact_number = phone
                if h_block and not existing_s.hostel_block:
                    existing_s.hostel_block = h_block
                if veh_type and not existing_s.vehicle_type:
                    existing_s.vehicle_type = veh_type
                if transport_type and not existing_s.transportation_type:
                    existing_s.transportation_type = transport_type
                if not existing_s.accommodation_notes:
                    existing_s.accommodation_notes = f"{res_type} record verified for {yr}"
                if photo:
                    existing_s.photo_url = photo
                print(f"[Seed] Updated Student: {reg_no} - {name} with verified embedding & addresses")
        db.commit()

        # Seed biometric templates for unique enrolled identities (preventing duplicates)
        db.query(BiometricTemplate).filter(BiometricTemplate.person_identifier.in_(["22ECE1004", "22ECE1005", "22ECE1006"])).delete(synchronize_session=False)
        db.commit()
        enrolled_faces = [
            ("student", "23MED0412", "Sur", "/faces/sur_crop.jpg"),
            ("student", "23AHS0185", "Mon", "/faces/mon_crop.jpg"),
            ("student", "22ECE0531", "Mith", "/faces/mith_crop.jpg"),
            ("student", "22CSE0789", "Thiru", "/faces/thiru_crop.jpg"),
            ("student", "22ECE1001", "Dummy Student 1", "/faces/student_details/22ECE1001_crop.jpg"),
            ("student", "22ECE1002", "Dummy Student 2", "/faces/student_details/22ECE1002_crop.jpg"),
            ("student", "22ECE1003", "Dummy Student 3", "/faces/student_details/22ECE1003_crop.jpg"),
            ("student", "22ECE1007", "Dummy Student 7", "/faces/student_details/22ECE1007_crop.jpg"),
            ("student", "22ECE1008", "Dummy Student 8", "/faces/student_details/22ECE1008_crop.jpg"),
            ("student", "22ECE1009", "Dummy Student 9", "/faces/student_details/22ECE1009_crop.jpg"),
            ("student", "22ECE1010", "Dummy Student 10", "/faces/student_details/22ECE1010_crop.jpg"),
            ("staff", "EEC-STF-001", "Dummy Staff 1", "/faces/student_details/EEC-STF-001_crop.jpg"),
        ]
        for p_type, reg_no, p_name, photo in enrolled_faces:
            existing_bt = db.query(BiometricTemplate).filter(BiometricTemplate.person_identifier == reg_no).first()
            emb = enrolled_embeddings.get(reg_no, enrolled_embeddings.get(p_name, [float((hash(reg_no + str(i)) % 1000) / 1000.0) for i in range(128)]))
            if not existing_bt:
                bt = BiometricTemplate(
                    person_type=p_type,
                    person_identifier=reg_no,
                    embedding_data=json.dumps(emb),
                    model_version="sface-yunet-v1",
                    is_active=True,
                )
                db.add(bt)
                print(f"[Seed] Created BiometricTemplate: {reg_no}")
            else:
                existing_bt.embedding_data = json.dumps(emb)
                existing_bt.model_version = "sface-yunet-v1"
                existing_bt.is_active = True
                print(f"[Seed] Updated BiometricTemplate: {reg_no}")
        db.commit()

        # 5. Staff
        staff_data = [
            ("EMP-MED-104", "Dr. Malathi N", "Cardiology", "Associate Professor", None, inst.id),
            ("EMP-SUR-208", "Dr. Arun Kumar", "General Surgery", "Professor & HOD", None, inst.id),
            ("EMP-PHARM-301", "Prof. S. Venkatesh", "Pharmacology", "Associate Professor", None, inst.id),
            ("EEC-STF-001", "Dummy Staff 1", "Electronics & Communication", "Assistant Professor", "/faces/student_details/EEC-STF-001_crop.jpg", inst_eec.id),
        ]
        for emp_id, name, dept, desig, photo, i_id in staff_data:
            existing_st = db.query(Staff).filter(Staff.employee_id == emp_id).first()
            if emp_id in enrolled_embeddings:
                emb_vec = enrolled_embeddings[emp_id]
            elif name in enrolled_embeddings:
                emb_vec = enrolled_embeddings[name]
            else:
                emb_vec = [float((hash(emp_id + str(i)) % 1000) / 1000.0) for i in range(128)]

            if not existing_st:
                st = Staff(
                    employee_id=emp_id,
                    name=name,
                    department=dept,
                    designation=desig,
                    institution_id=i_id,
                    photo_url=photo,
                    face_embedding=json.dumps(emb_vec),
                    is_active=True,
                )
                db.add(st)
                print(f"[Seed] Created Staff: {emp_id} - {name}")
            else:
                existing_st.face_embedding = json.dumps(emb_vec)
                existing_st.is_active = True
                existing_st.institution_id = i_id
                if photo:
                    existing_st.photo_url = photo
                print(f"[Seed] Updated Staff: {emp_id} - {name}")
        db.commit()
        db.commit()

        # 6. Visitor Passes
        now_utc = datetime.now(timezone.utc)
        today_str = now_utc.strftime("%Y-%m-%d")
        yesterday_str = (now_utc - timedelta(days=1)).strftime("%Y-%m-%d")
        next_week_str = (now_utc + timedelta(days=7)).strftime("%Y-%m-%d")

        vp_data = [
            {
                "pass_number": "VP-2026-0001",
                "visitor_name": "R. Natarajan",
                "visitor_phone": "+91 98401 23456",
                "purpose": "Guest Lecture on Clinical Ethics",
                "event_name": "Medical Ethics Seminar",
                "event_purpose": "Invited Keynote Talk",
                "start_date": today_str,
                "end_date": next_week_str,
                "accessible_blocks": ["Main Gate", "Block A", "Library Block"],
                "coordinator_name": "Prof. S. Venkatesh",
                "coordinator_phone": "9876543212",
                "status": "Active",
                "is_bulk": False,
                "created_by": "P. Anitha",
            },
            {
                "pass_number": "VP-2026-0002",
                "visitor_name": "S. Meenakshi Sundaram",
                "visitor_phone": "+91 94431 23456",
                "purpose": "Parent Visit - Bharathi Hostel B-204",
                "event_name": None,
                "event_purpose": None,
                "start_date": today_str,
                "end_date": today_str,
                "accessible_blocks": ["Main Gate", "Bharathi Hostel"],
                "coordinator_name": "Dr. K. Raman",
                "coordinator_phone": "9876543211",
                "status": "Active",
                "is_bulk": False,
                "created_by": "P. Anitha",
            },
            {
                "pass_number": "VP-2026-0003",
                "visitor_name": "K. Ganesan & Team",
                "visitor_phone": "+91 97891 23456",
                "purpose": "Medical Gas Pipeline Maintenance",
                "event_name": "Facility Maintenance",
                "event_purpose": "Hospital Wing Service",
                "start_date": yesterday_str,
                "end_date": today_str,
                "accessible_blocks": ["Main Gate", "Block B"],
                "coordinator_name": "Dr. Arun Kumar",
                "coordinator_phone": "9842211008",
                "status": "Cancelled",
                "is_bulk": True,
                "cancellation_reason": "Work rescheduled by biomedical engineering contractor team",
                "cancelled_by": "P. Anitha",
                "created_by": "P. Anitha",
            },
            {
                "pass_number": "VP-2026-0004",
                "visitor_name": "Dr. Arvind Subramanian",
                "visitor_phone": "+91 98420 55441",
                "purpose": "External Practical Examiner Visit",
                "event_name": "University Viva",
                "event_purpose": "Department Assessment",
                "start_date": (now_utc - timedelta(days=5)).strftime("%Y-%m-%d"),
                "end_date": (now_utc - timedelta(days=4)).strftime("%Y-%m-%d"),
                "accessible_blocks": ["Main Gate", "Block A", "Block B"],
                "coordinator_name": "Dr. Malathi N",
                "coordinator_phone": "9842299014",
                "status": "Expired",
                "is_bulk": False,
                "created_by": "P. Anitha",
            },
            {
                "pass_number": "VP-2026-0005",
                "visitor_name": "IEEE Student Chapter Delegates",
                "visitor_phone": "+91 97901 33442",
                "purpose": "Inter-College Hackathon & Technical Symposium",
                "event_name": "TechFest 2026",
                "event_purpose": "Symposium Delegates",
                "start_date": today_str,
                "end_date": (now_utc + timedelta(days=2)).strftime("%Y-%m-%d"),
                "accessible_blocks": ["Main Gate", "Block A", "Library Block"],
                "coordinator_name": "Prof. S. Venkatesh",
                "coordinator_phone": "9876543212",
                "status": "Active",
                "is_bulk": True,
                "created_by": "P. Anitha",
            },
        ]
        for vp_item in vp_data:
            existing_vp = db.query(VisitorPass).filter(VisitorPass.pass_number == vp_item["pass_number"]).first()
            if not existing_vp:
                vp = VisitorPass(
                    **vp_item,
                    cancelled_at=(now_utc - timedelta(hours=4)) if vp_item["status"] == "Cancelled" else None,
                )
                db.add(vp)
                print(f"[Seed] Created VisitorPass: {vp_item['pass_number']}")
        db.commit()

        # 7. Access Logs (spanning last 7 days for rich Trend Graph, Pie Chart & Entry Logs filtering)
        def make_ts(days_ago: int, hour: int, minute: int):
            return now_utc - timedelta(days=days_ago, hours=max(0, now_utc.hour - hour), minutes=minute)

        vp_active = db.query(VisitorPass).filter(VisitorPass.pass_number == "VP-2026-0001").first()
        students_by_reg = {s.register_number: s for s in db.query(Student).all()}
        staff_by_emp = {st.employee_id: st for st in db.query(Staff).all()}

        logs_data = [
            # Today (0 days ago)
            ("ENT-2026-1001", "Student", "Sur", "23MED0412", "+91 98765 12041", "General Medicine & Surgery", "Main Gate", "G. Selvam", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": now_utc.strftime("%d-%m-%Y %H:%M"), "action_taken": "Face verified at Main Gate"}
            ], 0, 8, 15, "/faces/sur_crop.jpg"),
            ("ENT-2026-1002", "Student", "Mon", "23AHS0185", "+91 98765 12185", "Medical Laboratory Technology", "Block A", "P. Murugan", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "P. Murugan", "actorNumber": "SG-102", "timestamp": now_utc.strftime("%d-%m-%Y %H:%M"), "action_taken": "Bus pass & face verified"}
            ], 0, 9, 5, "/faces/mon_crop.jpg"),
            ("ENT-2026-1003", "Staff", "Dr. Malathi N", "EMP-MED-104", "+91 98422 99014", "Cardiology", "Block B", "G. Selvam", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": now_utc.strftime("%d-%m-%Y %H:%M"), "action_taken": "Faculty ID & face verified"}
            ], 0, 9, 30, None),
            ("ENT-2026-1004", "Visitor", "R. Natarajan", "VP-2026-0001", "+91 98401 23456", "Guest Speaker", "Library Block", "V. Anbarasu", "ENTRY", "Visitor Pass", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "V. Anbarasu", "actorNumber": "SG-104", "timestamp": now_utc.strftime("%d-%m-%Y %H:%M"), "action_taken": "Visitor pass VP-2026-0001 verified"}
            ], 0, 10, 10, None),
            # 1 day ago
            ("ENT-2026-1005", "Student", "Ananya Krishnan", "23ECE0721", "+91 98765 12721", "Electronics & Communication", "Main Gate", "G. Selvam", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": (now_utc - timedelta(days=1)).strftime("%d-%m-%Y 08:45"), "action_taken": "Face verified at Main Gate"}
            ], 1, 8, 45, None),
            ("ENT-2026-1006", "Student", "Rahul Menon", "22CSE1048", "+91 98765 12048", "Computer Science & Engg", "Main Gate", "G. Selvam", "ENTRY", "Register Number", "Authorized", "Revoked", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": (now_utc - timedelta(days=1)).strftime("%d-%m-%Y 10:15"), "action_taken": "Host approval granted"},
                {"type": "Revoked", "actor": "Col. R. Sundaram", "actorNumber": "CSO-001", "timestamp": (now_utc - timedelta(days=1)).strftime("%d-%m-%Y 11:20"), "reason": "Gate pass revoked after vehicle parking violation", "action_taken": "Revoked by CSO after parking check"}
            ], 1, 10, 15, None),
            ("ENT-2026-1007", "Student", "Kavitha R", "22MBBS041", "+91 98765 12042", "MBBS", "Bharathi Hostel", "K. Suresh", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "K. Suresh", "actorNumber": "SG-103", "timestamp": (now_utc - timedelta(days=1)).strftime("%d-%m-%Y 18:10"), "action_taken": "Hostel resident verified"}
            ], 1, 18, 10, None),
            # 2 days ago
            ("ENT-2026-1008", "Student", "Mohammed Farhan", "21BPT019", "+91 98765 12019", "Physiotherapy", "Bharathi Hostel", "K. Suresh", "EXIT", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "K. Suresh", "actorNumber": "SG-103", "timestamp": (now_utc - timedelta(days=2)).strftime("%d-%m-%Y 07:50"), "action_taken": "Hostel morning exit logged"}
            ], 2, 7, 50, None),
            ("ENT-2026-1009", "Staff", "Dr. Arun Kumar", "EMP-SUR-208", "+91 98422 11008", "General Surgery", "Block A", "P. Murugan", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "P. Murugan", "actorNumber": "SG-102", "timestamp": (now_utc - timedelta(days=2)).strftime("%d-%m-%Y 09:05"), "action_taken": "Department HOD verified"}
            ], 2, 9, 5, None),
            # 3 days ago
            ("ENT-2026-1010", "Student", "Pooja Sundaram", "24NUR005", "+91 98765 12005", "B.Sc Nursing", "Block B", "G. Selvam", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": (now_utc - timedelta(days=3)).strftime("%d-%m-%Y 08:30"), "action_taken": "Face match verified"}
            ], 3, 8, 30, None),
            ("ENT-2026-1011", "Student", "Mith", "22ECE0531", "+91 98765 12531", "Electronics & Communication", "Library Block", "V. Anbarasu", "ENTRY", "Face Recognition", "Authorized", "Revoked", [
                {"type": "Revoked", "actor": "Col. R. Sundaram", "actorNumber": "CSO-001", "timestamp": (now_utc - timedelta(days=3)).strftime("%d-%m-%Y 15:40"), "reason": "Late entry pass cancelled following hostel warden audit", "action_taken": "Late entry pass revoked"}
            ], 3, 14, 15, "/faces/mith_crop.jpg"),
            # 4 & 5 days ago
            ("ENT-2026-1012", "Student", "Thiru", "22CSE0789", "+91 98765 12789", "Computer Science & Engineering", "Main Gate", "G. Selvam", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "G. Selvam", "actorNumber": "SG-101", "timestamp": (now_utc - timedelta(days=4)).strftime("%d-%m-%Y 09:12"), "action_taken": "Vehicle & face verified"}
            ], 4, 9, 12, "/faces/thiru_crop.jpg"),
            ("ENT-2026-1013", "Staff", "Prof. S. Venkatesh", "EMP-PHARM-301", "+91 98765 43212", "Pharmacology", "Library Block", "V. Anbarasu", "ENTRY", "Face Recognition", "Authorized", "Verified", [
                {"type": "Authorised", "actor": "V. Anbarasu", "actorNumber": "SG-104", "timestamp": (now_utc - timedelta(days=5)).strftime("%d-%m-%Y 11:20"), "action_taken": "Staff entry verified"}
            ], 5, 11, 20, None),
            # Unauthorized entries (visible in CSO & Supervisor, excluded from Manager)
            ("SEC-2026-0012", "Unauthorized", "Unknown Visitor (Hospital Gate)", "UNREC-FACE", "+91 98400 77812", "N/A", "Gate 2 Hospital Entrance", "P. Murugan", "ENTRY", "Face Recognition", "Unauthorized", "Pending Verification", [
                {"type": "Unauthorised", "actor": "P. Murugan", "actorNumber": "SG-102", "timestamp": now_utc.strftime("%d-%m-%Y 10:15"), "reason": "Unrecognized face scan at hospital gate", "location": "Gate 2 Hospital Entrance", "contact_number": "+91 98400 77812", "address": "Samayapuram Road, Trichy", "purpose": "Looking for OPD block without pass"}
            ], 0, 10, 15, "/faces/intruder_den_4039.jpg"),
            ("SEC-2026-0013", "Unauthorized", "Ramesh K (Unregistered)", "UNREC-FACE", "+91 94421 66510", "N/A", "Main Gate", "G. Selvam", "ENTRY", "Face Recognition", "Unauthorized", "Unauthorised", [
                {"type": "Unauthorised", "actor": "M. Rajesh", "actorNumber": "SUP-01", "timestamp": (now_utc - timedelta(days=1)).strftime("%d-%m-%Y 13:20"), "reason": "Escalated after invalid visitor reference", "action_taken": "Denied entry and escorted off campus", "location": "Main Gate", "contact_number": "+91 94421 66510", "address": "No. 8 Woraiyur, Trichy", "purpose": "Vendor delivery without prior approval"}
            ], 1, 13, 10, None),
            ("SEC-2026-0014", "Unauthorized", "Suresh Babu (Tailgating)", "UNREC-FACE", "+91 99442 11904", "N/A", "Bharathi Hostel", "K. Suresh", "ENTRY", "Face Recognition", "Unauthorized", "Unauthorised", [
                {"type": "Unauthorised", "actor": "M. Rajesh", "actorNumber": "SUP-01", "timestamp": (now_utc - timedelta(days=3)).strftime("%d-%m-%Y 19:45"), "reason": "Attempted hostel entry behind resident batch", "action_taken": "Flagged & denied hostel access", "location": "Bharathi Hostel", "contact_number": "+91 99442 11904", "address": "Srirangam, Trichy", "purpose": "Friend visit without warden pass"}
            ], 3, 19, 30, None),
        ]
        for r_id, p_type, name, ident, phone, dept, loc, g_name, ev, meth, stat, r_stat, acts, days_ago, hr, mn, snap in logs_data:
            existing_log = db.query(AccessLog).filter(AccessLog.record_identifier == r_id).first()
            if not existing_log:
                st_obj = students_by_reg.get(ident)
                sf_obj = staff_by_emp.get(ident)
                al = AccessLog(
                    record_identifier=r_id,
                    person_type=p_type,
                    name=name,
                    identifier_value=ident,
                    phone_number=phone,
                    department=dept,
                    location_block=loc,
                    guard_name=g_name,
                    event_type=ev,
                    verification_method=meth,
                    verification_status=stat,
                    review_status=r_stat,
                    review_actions=acts,
                    flag_reason=acts[-1].get("reason") if stat == "Unauthorized" and acts else None,
                    snapshot_url=snap,
                    student_id=st_obj.id if st_obj else None,
                    staff_id=sf_obj.id if sf_obj else None,
                    visitor_pass_id=vp_active.id if p_type == "Visitor" and vp_active else None,
                    timestamp=make_ts(days_ago, hr, mn),
                )
                db.add(al)
                print(f"[Seed] Created Access Log: {r_id} ({stat})")
        db.commit()

        # 8. Security Reports (Misbehave / AUTHORISED & UNAUTHORISED across all statuses & recent days)
        sec_user = db.query(User).filter(User.username == "security").first()
        sup_user = db.query(User).filter(User.username == "supervisor").first()
        cso_user = db.query(User).filter(User.username == "cso").first()

        reports_seed = [
            {
                "report_id": "RPT-2026-1001",
                "classification": "AUTHORISED",
                "person_name": "Sur",
                "mobile_number": "+91 98765 12041",
                "register_number": "23MED0412",
                "authorisation_details": {
                    "person_type": "Student",
                    "register_number": "23MED0412",
                    "department": "General Medicine & Surgery",
                    "year": "II Year",
                    "batch": "2023 - 2028",
                    "residence_type": "Hostel",
                    "hostel_name": "Bharathi Hostel",
                    "room_number": "B-204",
                },
                "location_block": "Bharathi Hostel",
                "security_comments": "Returned past curfew hours and argued with hostel gate guard during ID verification.",
                "status": "PENDING REVIEW",
                "days_ago": 0,
            },
            {
                "report_id": "RPT-2026-1002",
                "classification": "AUTHORISED",
                "person_name": "Rahul Menon",
                "mobile_number": "+91 98765 12048",
                "register_number": "22CSE1048",
                "authorisation_details": {
                    "person_type": "Student",
                    "register_number": "22CSE1048",
                    "department": "Computer Science & Engg",
                    "year": "III Year",
                    "batch": "2022 - 2026",
                    "residence_type": "Day Scholar",
                    "vehicle_number": "TN-45-AZ-9988",
                },
                "location_block": "Main Gate",
                "security_comments": "Over-speeding two-wheeler near pedestrian crossing at Main Gate and ignored stop signal.",
                "maintenance_comments": "Reviewed CCTV clip with gate officer and issued initial warning.",
                "supervisor_comments": "Escalating repeat traffic violation to CSO for disciplinary action.",
                "status": "ESCALATED TO CSO",
                "days_ago": 1,
            },
            {
                "report_id": "RPT-2026-1003",
                "classification": "AUTHORISED",
                "person_name": "Ananya Krishnan",
                "mobile_number": "+91 98765 12721",
                "register_number": "23ECE0721",
                "authorisation_details": {
                    "person_type": "Student",
                    "register_number": "23ECE0721",
                    "department": "Electronics & Communication",
                    "year": "II Year",
                    "batch": "2023 - 2027",
                    "residence_type": "Day Scholar",
                    "bus_route": "Route 12",
                },
                "location_block": "Block A",
                "security_comments": "Attempted entry to restricted laboratory corridor without faculty authorization.",
                "supervisor_comments": "Verified lab timetable; escalated for formal counseling note.",
                "cso_comments": "Conducted counseling session with student and notified Department HOD.",
                "status": "ACTION TAKEN",
                "days_ago": 2,
            },
            {
                "report_id": "RPT-2026-1004",
                "classification": "AUTHORISED",
                "person_name": "Dr. Malathi N",
                "mobile_number": "+91 98422 99014",
                "register_number": "EMP-MED-104",
                "authorisation_details": {
                    "person_type": "Staff",
                    "employee_id": "EMP-MED-104",
                    "department": "Cardiology",
                    "designation": "Associate Professor",
                },
                "location_block": "Library Block",
                "security_comments": "Propped open emergency exit door at Library Block after closing inspection.",
                "status": "PENDING REVIEW",
                "days_ago": 3,
            },
            {
                "report_id": "RPT-2026-1005",
                "classification": "AUTHORISED",
                "person_name": "Kavitha R",
                "mobile_number": "+91 98765 12042",
                "register_number": "22MBBS041",
                "authorisation_details": {
                    "person_type": "Student",
                    "register_number": "22MBBS041",
                    "department": "MBBS",
                    "year": "III Year",
                    "batch": "2022 - 2027",
                    "residence_type": "Hostel",
                    "hostel_name": "Kaveri Hostel",
                    "room_number": "304",
                },
                "location_block": "Block B",
                "security_comments": "Reported for unauthorized equipment movement in Block B corridor.",
                "supervisor_comments": "Clarified with biomedical lab coordinator.",
                "revocation_reason": "Lab coordinator confirmed prior permission slip was misplaced at gate; report revoked.",
                "status": "REVOKED",
                "days_ago": 4,
            },
            {
                "report_id": "RPT-2026-1006",
                "classification": "AUTHORISED",
                "person_name": "Mohammed Farhan",
                "mobile_number": "+91 98765 12019",
                "register_number": "21BPT019",
                "authorisation_details": {
                    "person_type": "Student",
                    "register_number": "21BPT019",
                    "department": "Physiotherapy",
                    "year": "IV Year",
                    "batch": "2021 - 2025",
                    "residence_type": "Hostel",
                    "hostel_name": "Ponni Hostel",
                    "room_number": "112",
                },
                "location_block": "Main Gate",
                "security_comments": "Shared ID badge with an external visitor at Main Gate turnstile.",
                "supervisor_comments": "Badge misuse confirmed on gate camera; escalated to CSO.",
                "status": "ESCALATED TO CSO",
                "days_ago": 5,
            },
            # Unauthorised Reports (for CSO & Supervisor)
            {
                "report_id": "RPT-2026-2001",
                "classification": "UNAUTHORISED",
                "person_name": "Unknown Person (Gate 2)",
                "mobile_number": "+91 98400 77812",
                "register_number": None,
                "authorisation_details": {"source": "Gate 2 Security Scan", "notes": "No valid visitor pass"},
                "location_block": "Gate 2 Hospital Entrance",
                "security_comments": "Unregistered individual attempted entry near pharmacy corridor.",
                "status": "PENDING REVIEW",
                "days_ago": 0,
            },
            {
                "report_id": "RPT-2026-2002",
                "classification": "UNAUTHORISED",
                "person_name": "Karthikeya (Unverified)",
                "mobile_number": "+91 94430 88219",
                "register_number": None,
                "authorisation_details": {"source": "Main Gate Patrol"},
                "location_block": "Main Gate",
                "security_comments": "Presented expired contractor badge from 2025.",
                "supervisor_comments": "Confiscated expired badge and escalated to CSO.",
                "status": "ESCALATED TO CSO",
                "days_ago": 2,
            },
            {
                "report_id": "RPT-2026-2003",
                "classification": "UNAUTHORISED",
                "person_name": "Prakash V (External)",
                "mobile_number": "+91 97890 44120",
                "register_number": None,
                "authorisation_details": {"source": "Library Perimeter"},
                "location_block": "Library Block",
                "security_comments": "Found near rear parking area without campus ID.",
                "supervisor_comments": "Escorted to security desk for verification.",
                "cso_comments": "Issued trespass warning and logged vehicle plate in blacklist.",
                "status": "ACTION TAKEN",
                "days_ago": 4,
            },
        ]

        for rpt_item in reports_seed:
            existing_rpt = db.query(Report).filter(Report.report_id == rpt_item["report_id"]).first()
            if not existing_rpt:
                created_dt = now_utc - timedelta(days=rpt_item["days_ago"], hours=2)
                rpt = Report(
                    report_id=rpt_item["report_id"],
                    classification=rpt_item["classification"],
                    person_name=rpt_item["person_name"],
                    mobile_number=rpt_item["mobile_number"],
                    register_number=rpt_item["register_number"],
                    authorisation_details=rpt_item["authorisation_details"],
                    location_block=rpt_item["location_block"],
                    security_comments=rpt_item["security_comments"],
                    reported_by_user_id=sec_user.id if sec_user else None,
                    reported_by_name="G. Selvam",
                    reported_by_username="security",
                    reported_by_role="security",
                    reported_by_identifier="SG-101",
                    status=rpt_item["status"],
                    maintenance_comments=rpt_item.get("maintenance_comments"),
                    maintenance_by_name="M. Rajesh" if rpt_item.get("maintenance_comments") else None,
                    maintenance_by_id="SUP-01" if rpt_item.get("maintenance_comments") else None,
                    maintenance_at=(created_dt + timedelta(minutes=25)) if rpt_item.get("maintenance_comments") else None,
                    supervisor_comments=rpt_item.get("supervisor_comments"),
                    supervisor_name="M. Rajesh" if rpt_item.get("supervisor_comments") else None,
                    supervisor_id="SUP-01" if rpt_item.get("supervisor_comments") else None,
                    escalated_at=(created_dt + timedelta(minutes=40)) if rpt_item["status"] in ("ESCALATED TO CSO", "ACTION TAKEN") else None,
                    cso_comments=rpt_item.get("cso_comments"),
                    cso_name="Col. R. Sundaram" if rpt_item.get("cso_comments") else None,
                    cso_id="CSO-001" if rpt_item.get("cso_comments") else None,
                    action_taken_at=(created_dt + timedelta(hours=2)) if rpt_item["status"] == "ACTION TAKEN" else None,
                    revocation_reason=rpt_item.get("revocation_reason"),
                    revoked_by_name="Col. R. Sundaram" if rpt_item["status"] == "REVOKED" else None,
                    revoked_by_role="cso" if rpt_item["status"] == "REVOKED" else None,
                    revoked_at=(created_dt + timedelta(hours=1)) if rpt_item["status"] == "REVOKED" else None,
                    created_at=created_dt,
                    updated_at=created_dt,
                )
                db.add(rpt)
                db.flush()

                db.add(ReportHistory(
                    report_pk=rpt.id,
                    report_id=rpt.report_id,
                    action_type="SUBMITTED",
                    actor_user_id=sec_user.id if sec_user else None,
                    actor_name="G. Selvam",
                    actor_role="security",
                    actor_identifier="SG-101",
                    comments=rpt.security_comments,
                    previous_status=None,
                    new_status="PENDING REVIEW",
                    action_timestamp=created_dt,
                ))
                if rpt.supervisor_comments:
                    db.add(ReportHistory(
                        report_pk=rpt.id,
                        report_id=rpt.report_id,
                        action_type="ESCALATED TO CSO",
                        actor_user_id=sup_user.id if sup_user else None,
                        actor_name="M. Rajesh",
                        actor_role="supervisor",
                        actor_identifier="SUP-01",
                        comments=rpt.supervisor_comments,
                        previous_status="PENDING REVIEW",
                        new_status="ESCALATED TO CSO",
                        action_timestamp=created_dt + timedelta(minutes=40),
                    ))
                if rpt.cso_comments:
                    db.add(ReportHistory(
                        report_pk=rpt.id,
                        report_id=rpt.report_id,
                        action_type="ACTION TAKEN",
                        actor_user_id=cso_user.id if cso_user else None,
                        actor_name="Col. R. Sundaram",
                        actor_role="cso",
                        actor_identifier="CSO-001",
                        comments=rpt.cso_comments,
                        previous_status="ESCALATED TO CSO",
                        new_status="ACTION TAKEN",
                        action_timestamp=created_dt + timedelta(hours=2),
                    ))
                if rpt.revocation_reason:
                    db.add(ReportHistory(
                        report_pk=rpt.id,
                        report_id=rpt.report_id,
                        action_type="REVOKED",
                        actor_user_id=cso_user.id if cso_user else None,
                        actor_name="Col. R. Sundaram",
                        actor_role="cso",
                        actor_identifier="CSO-001",
                        comments=rpt.revocation_reason,
                        previous_status="PENDING REVIEW",
                        new_status="REVOKED",
                        action_timestamp=created_dt + timedelta(hours=1),
                    ))
                print(f"[Seed] Created Report: {rpt_item['report_id']} ({rpt_item['classification']} - {rpt_item['status']})")
        db.commit()

        # 9. Manager Requests
        mr_seed = [
            {
                "request_id": "REQ-2026-0001",
                "manager_username": "manager",
                "manager_name": "Dr. M. Senthil",
                "institution": "SRM GROUP OF INSTITUTIONS TRICHY",
                "subject": "Access / Permission Request",
                "message": "Please enable permanent address editing for Institution B hostel verification drive.",
                "status": "Replied",
                "reply_message": "Approved. Permanent address field edit access has been enabled for Institute Manager.",
                "admin_name": "A. Balaji",
                "admin_username": "admin",
                "days_ago": 3,
            },
            {
                "request_id": "REQ-2026-0002",
                "manager_username": "manager",
                "manager_name": "Dr. M. Senthil",
                "institution": "SRM GROUP OF INSTITUTIONS TRICHY",
                "subject": "Student Data Update",
                "message": "Requesting bulk department correction for 2024 Nursing batch students.",
                "status": "Viewed",
                "admin_name": "A. Balaji",
                "admin_username": "admin",
                "days_ago": 1,
            },
            {
                "request_id": "REQ-2026-0003",
                "manager_username": "manager",
                "manager_name": "Dr. M. Senthil",
                "institution": "SRM GROUP OF INSTITUTIONS TRICHY",
                "subject": "Accommodation Update",
                "message": "New hostel wing Bharathi Block-C rooms added for II Year transfers.",
                "status": "Sent",
                "days_ago": 0,
            },
        ]
        for mr in mr_seed:
            if not db.query(ManagerRequest).filter(ManagerRequest.request_id == mr["request_id"]).first():
                c_dt = now_utc - timedelta(days=mr["days_ago"], hours=3)
                db.add(ManagerRequest(
                    request_id=mr["request_id"],
                    manager_username=mr["manager_username"],
                    manager_name=mr["manager_name"],
                    institution=mr["institution"],
                    subject=mr["subject"],
                    message=mr["message"],
                    status=mr["status"],
                    created_at=c_dt,
                    admin_viewed_at=(c_dt + timedelta(hours=1)) if mr["status"] in ("Viewed", "Replied") else None,
                    admin_username=mr.get("admin_username"),
                    admin_name=mr.get("admin_name"),
                    reply_message=mr.get("reply_message"),
                    replied_at=(c_dt + timedelta(hours=2)) if mr["status"] == "Replied" else None,
                ))
                print(f"[Seed] Created ManagerRequest: {mr['request_id']}")
        db.commit()

        # 10. Notifications
        if db.query(Notification).count() == 0:
            notif_seed = [
                ("manager", "manager", "Misbehaviour Report", "Sur (23MED0412) reported at Bharathi Hostel", "MISBEHAVIOUR", "RPT-2026-1001"),
                ("manager", "manager", "Admin Reply Received", "Admin replied to REQ-2026-0001 (Access / Permission Request)", "INFO", "REQ-2026-0001"),
                ("cso", "cso", "Unauthorised Alert", "Unknown Person (Gate 2) reported at Gate 2 Hospital Entrance", "UNAUTHORISED", "RPT-2026-2001"),
                ("cso", "cso", "Escalated Misbehaviour", "Rahul Menon (22CSE1048) escalated to CSO by M. Rajesh", "MISBEHAVIOUR", "RPT-2026-1002"),
                ("supervisor", "supervisor", "Misbehaviour Report", "Dr. Malathi N (EMP-MED-104) reported at Library Block", "MISBEHAVIOUR", "RPT-2026-1004"),
                ("admin", "admin", "New Manager Request", "Dr. M. Senthil submitted REQ-2026-0003 (Accommodation Update)", "INFO", "REQ-2026-0003"),
            ]
            for r_role, r_user, title, msg, n_type, ref_id in notif_seed:
                db.add(Notification(
                    recipient_role=r_role,
                    recipient_username=r_user,
                    title=title,
                    message=msg,
                    notification_type=n_type,
                    reference_id=ref_id,
                    is_read=False,
                ))
            db.commit()
            print(f"[Seed] Created {len(notif_seed)} sample notifications")

        # 11. Accommodation History & Backend Audit Logs
        if db.query(AccommodationHistory).count() == 0:
            sur_student = students_by_reg.get("23MED0412")
            mon_student = students_by_reg.get("23AHS0185")
            if sur_student:
                db.add(AccommodationHistory(
                    student_id=sur_student.id,
                    register_number=sur_student.register_number,
                    previous_residence_type="Hostel",
                    previous_details={"hostel_name": "Bharathi Hostel", "room_number": "B-202"},
                    new_residence_type="Hostel",
                    new_details={"hostel_name": "Bharathi Hostel", "room_number": "B-204", "hostel_block": "Block B"},
                    effective_date=yesterday_str,
                    updated_by="Dr. M. Senthil",
                ))
            if mon_student:
                db.add(AccommodationHistory(
                    student_id=mon_student.id,
                    register_number=mon_student.register_number,
                    previous_residence_type="Day Scholar",
                    previous_details={"bus_route": "Route M-10", "bus_boarding_point": "Junction"},
                    new_residence_type="Day Scholar",
                    new_details={"bus_route": "Route M-14", "bus_boarding_point": "Trichy Central Junction"},
                    effective_date=(now_utc - timedelta(days=2)).strftime("%Y-%m-%d"),
                    updated_by="Dr. R. Karthik",
                ))
            db.commit()
            print("[Seed] Created sample accommodation history records")

        if db.query(AuditLog).count() == 0:
            audit_seed = [
                ("manager", "manager", "STUDENT_UPDATE", "Student", "23MED0412", {"field": "room_number", "old": "B-202", "new": "B-204"}),
                ("access", "access-supervisor", "PASS_CREATE", "VisitorPass", "VP-2026-0001", {"visitor": "R. Natarajan"}),
                ("access", "access-supervisor", "PASS_CANCEL", "VisitorPass", "VP-2026-0003", {"reason": "Work rescheduled"}),
                ("cso", "cso", "REPORT_ACTION", "Report", "RPT-2026-1003", {"status": "ACTION TAKEN"}),
                ("admin", "admin", "SETTINGS_UPDATE", "Permissions", "manager", {"permanent_address": True}),
            ]
            for actor, a_role, act, t_type, t_id, det in audit_seed:
                db.add(AuditLog(
                    actor_username=actor,
                    actor_role=a_role,
                    action=act,
                    target_type=t_type,
                    target_id=t_id,
                    details=det,
                ))
            db.commit()
            print("[Seed] Created sample backend audit logs")

        print("\n[SUCCESS] Database seeding successfully completed!")

    except Exception as e:
        db.rollback()
        print(f"[Seed] Error during seeding: {e}")
        raise e
    finally:
        db.close()


if __name__ == "__main__":
    seed_database()
