export type SiiauCareer = {
  code: string;
  admissionCycle: string;
  label: string;
};

export type SiiauSessionContext = {
  code: string;
  pidm: string;
  careers: SiiauCareer[];
};

export type SiiauKardexRow = {
  nrc: string;
  courseCode: string;
  courseName: string;
  grade: number | null;
  gradeCode: string | null;
  gradeDescription: string | null;
  evaluationType: string | null;
  evaluationCode: string | null;
  credits: number;
};

export type SiiauKardex = {
  career: SiiauCareer;
  rows: SiiauKardexRow[];
};

/** Academica -> Ingreso */

export type SiiauIngresoCareer = {
  code: string;
  name: string;
  level: string;
  center: string;
  campus: string;
  status: string;
  admissionCycle: string;
  lastCycle: string;
};

export type SiiauAdmissionRecord = {
  cycle: string;
  previousSchool: string | null;
  admissionType: string;
  previousSchoolAverage: number | null;
  academicAptitudeScore: number | null;
  admissionScore: number | null;
  voluntaryContribution: number | null;
  careerName: string;
};

export type SiiauIngreso = {
  student: {
    code: string;
    name: string;
  };
  careers: SiiauIngresoCareer[];
  admissions: SiiauAdmissionRecord[];
};