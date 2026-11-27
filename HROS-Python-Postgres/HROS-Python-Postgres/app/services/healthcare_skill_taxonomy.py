
"""
HROS healthcare and hospital workforce skill taxonomy.

Canonical skill names are used for consistent matching.
Aliases help recognize different wording in resumes.
A matched phrase is evidence of a mention, not proof of competence.
"""

HEALTHCARE_SKILL_TAXONOMY = {
    "medical_specialties": {
        "General Medicine": ["Internal Medicine", "General Physician"],
        "Cardiology": ["Cardiac Medicine"],
        "Neurology": ["Clinical Neurology"],
        "Nephrology": ["Kidney Medicine"],
        "Oncology": ["Cancer Medicine", "Medical Oncology"],
        "Pediatrics": ["Paediatrics", "Child Health"],
        "Gynecology": ["Gynaecology"],
        "Obstetrics": ["Obstetric Care"],
        "Dermatology": ["Skin Specialist"],
        "Psychiatry": ["Mental Health"],
        "Pulmonology": ["Respiratory Medicine"],
        "Gastroenterology": ["Digestive Medicine"],
        "Endocrinology": ["Diabetes and Endocrine Care"],
        "Urology": ["Urological Medicine"],
        "Rheumatology": ["Joint and Autoimmune Medicine"],
        "Anesthesiology": ["Anaesthesiology", "Anesthesia"],
        "Emergency Medicine": ["Emergency Physician"],
        "Critical Care Medicine": ["Intensive Care Medicine"],
        "Radiology": ["Diagnostic Imaging"],
        "Pathology": ["Clinical Pathology"],
        "Family Medicine": ["Family Physician"],
        "Geriatric Medicine": ["Geriatrics"],
        "Infectious Disease": ["Infectious Diseases"],
        "Ophthalmology": ["Eye Specialist"],
        "ENT": ["Otorhinolaryngology", "Ear Nose and Throat"],
    },

    "surgery": {
        "General Surgery": ["General Surgeon"],
        "Laparoscopic Surgery": ["Minimally Invasive Surgery", "Keyhole Surgery"],
        "Orthopedic Surgery": ["Orthopaedic Surgery"],
        "Neurosurgery": ["Neurological Surgery"],
        "Cardiothoracic Surgery": ["Cardiac Surgery", "Thoracic Surgery"],
        "Plastic Surgery": ["Reconstructive Surgery"],
        "Pediatric Surgery": ["Paediatric Surgery"],
        "Vascular Surgery": ["Endovascular Surgery"],
        "Urological Surgery": ["Urology Surgery"],
        "Oncological Surgery": ["Surgical Oncology"],
        "Surgical Assistance": ["Surgical Assistant"],
        "Surgical Instrument Handling": ["Instrument Handling"],
        "Preoperative Care": ["Pre-operative Care"],
        "Postoperative Care": ["Post-operative Care"],
        "Wound Management": ["Wound Care"],
        "Surgical Sterilization": ["Sterile Instrument Processing"],
        "Operation Theatre Management": ["OT Management"],
        "Robotic Surgery": ["Robot-assisted Surgery"],
        "Endoscopy": ["Endoscopic Procedures"],
    },

    "nursing_and_patient_care": {
        "Nursing": ["Staff Nursing", "Registered Nurse"],
        "Patient Care": ["Direct Patient Care"],
        "ICU Nursing": ["Intensive Care Nursing", "Critical Care Nursing"],
        "Emergency Nursing": ["Casualty Nursing"],
        "Operation Theatre Nursing": ["OT Nursing", "Theatre Nursing"],
        "Pediatric Nursing": ["Paediatric Nursing"],
        "Cardiac Nursing": ["Cardiovascular Nursing"],
        "Oncology Nursing": ["Cancer Nursing"],
        "Dialysis Nursing": ["Renal Nursing"],
        "Community Health Nursing": ["Public Health Nursing"],
        "Geriatric Nursing": ["Elderly Care Nursing"],
        "Medication Administration": ["Drug Administration"],
        "Vital Signs Monitoring": ["Vital Signs Assessment"],
        "Patient Monitoring": ["Clinical Monitoring"],
        "IV Therapy": ["Intravenous Therapy"],
        "Wound Dressing": ["Dressing Changes"],
        "Catheterization": ["Urinary Catheterization"],
        "Blood Transfusion": ["Transfusion Administration"],
        "Infection Prevention": ["Infection Control"],
        "Clinical Documentation": ["Nursing Documentation"],
        "Patient Assessment": ["Clinical Assessment"],
        "Basic Life Support": ["BLS"],
        "Advanced Cardiac Life Support": ["ACLS"],
        "First Aid": ["Emergency First Aid"],
        "Patient Education": ["Health Education"],
        "Ventilator Care": ["Mechanical Ventilation Care"],
    },

    "diagnostics_and_technology": {
        "X-ray": ["Radiography", "Digital X-ray"],
        "CT Scan": ["Computed Tomography"],
        "MRI": ["Magnetic Resonance Imaging"],
        "Ultrasound": ["Sonography", "Ultrasonography"],
        "Mammography": ["Breast Imaging"],
        "ECG": ["Electrocardiography", "EKG"],
        "EEG": ["Electroencephalography"],
        "Echocardiography": ["2D Echo", "Cardiac Ultrasound"],
        "Phlebotomy": ["Blood Collection", "Venipuncture"],
        "Laboratory Testing": ["Clinical Laboratory Testing"],
        "Hematology": ["Haematology"],
        "Microbiology": ["Clinical Microbiology"],
        "Biochemistry": ["Clinical Biochemistry"],
        "Histopathology": ["Tissue Pathology"],
        "Blood Bank Operations": ["Blood Banking"],
        "Dialysis": ["Hemodialysis", "Haemodialysis"],
        "Pulmonary Function Testing": ["PFT"],
        "Medical Equipment Operation": ["Clinical Equipment Operation"],
    },

    "pharmacy": {
        "Pharmacy": ["Pharmaceutical Services"],
        "Clinical Pharmacy": ["Clinical Pharmacist"],
        "Medication Dispensing": ["Drug Dispensing"],
        "Medication Safety": ["Safe Medication Practices"],
        "Prescription Review": ["Prescription Verification"],
        "Drug Inventory Management": ["Pharmacy Stock Management"],
        "Pharmacovigilance": ["Adverse Drug Reaction Monitoring"],
    },

    "allied_health": {
        "Physiotherapy": ["Physical Therapy"],
        "Occupational Therapy": ["OT Rehabilitation"],
        "Speech Therapy": ["Speech Language Therapy"],
        "Respiratory Therapy": ["Respiratory Care"],
        "Nutrition and Dietetics": ["Clinical Nutrition", "Dietitian Services"],
        "Rehabilitation": ["Physical Rehabilitation"],
        "Audiology": ["Hearing Assessment"],
        "Optometry": ["Vision Testing"],
        "Prosthetics and Orthotics": ["Orthotic Services"],
    },

    "hospital_administration": {
        "Hospital Administration": ["Healthcare Administration"],
        "Hospital Operations": ["Healthcare Operations"],
        "Hospital Management": ["Healthcare Management"],
        "Medical Records Management": ["Health Information Management"],
        "Medical Billing": ["Hospital Billing"],
        "Medical Coding": ["Clinical Coding"],
        "Insurance and TPA Coordination": ["TPA Coordination"],
        "Healthcare HR": ["Hospital Human Resources"],
        "Recruitment": ["Healthcare Recruitment"],
        "Payroll Management": ["Hospital Payroll"],
        "Patient Coordination": ["Patient Relations"],
        "Front Office Management": ["Hospital Reception"],
        "Appointment Scheduling": ["Patient Scheduling"],
        "Quality Assurance": ["Healthcare Quality"],
        "Hospital Accreditation": ["NABH Accreditation", "JCI Accreditation"],
        "Healthcare Compliance": ["Hospital Compliance"],
        "Medical Audit": ["Clinical Audit"],
        "Healthcare Finance": ["Hospital Finance"],
        "Inventory Management": ["Hospital Inventory"],
        "Supply Chain Management": ["Hospital Supply Chain"],
    },

    "engineering_it_and_facilities": {
        "Biomedical Engineering": ["Clinical Engineering"],
        "Medical Equipment Maintenance": ["Biomedical Equipment Maintenance"],
        "Hospital IT Support": ["Healthcare IT Support"],
        "Hospital Information Systems": ["HIS"],
        "Electronic Medical Records": ["EMR", "Electronic Health Records", "EHR"],
        "Network Administration": ["Hospital Network Support"],
        "Systems Administration": ["IT Systems Administration"],
        "Electrical Maintenance": ["Hospital Electrical Maintenance"],
        "HVAC Maintenance": ["Hospital HVAC"],
        "Plumbing Maintenance": ["Hospital Plumbing"],
        "Facility Management": ["Hospital Facilities Management"],
        "Fire Safety": ["Fire Prevention"],
        "Occupational Safety": ["Workplace Safety"],
        "Disaster Management": ["Hospital Emergency Preparedness"],
    },

    "support_services": {
        "Housekeeping": ["Hospital Housekeeping"],
        "Sanitation": ["Hospital Sanitation"],
        "Laundry Operations": ["Hospital Laundry"],
        "Hospital Security": ["Healthcare Security"],
        "Ambulance Operations": ["Ambulance Services"],
        "Patient Transport": ["Patient Transportation"],
        "Food Services": ["Hospital Food Services"],
        "Kitchen Operations": ["Hospital Kitchen"],
        "Dietary Services": ["Patient Dietary Services"],
        "Ward Assistance": ["Ward Assistant"],
        "Patient Care Assistance": ["Patient Care Assistant", "Nursing Assistant"],
        "Mortuary Services": ["Mortuary Operations"],
        "CSSD Operations": ["Central Sterile Supply Department"],
    },
}


def get_all_skill_entries():
    """Return canonical skills with category and aliases."""

    entries = []

    for category, skills in HEALTHCARE_SKILL_TAXONOMY.items():
        for canonical_name, aliases in skills.items():
            entries.append({
                "name": canonical_name,
                "category": category,
                "aliases": aliases,
            })

    return entries
