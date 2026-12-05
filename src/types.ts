// Field names match the column headings in the Google Sheet exactly.

export type Cell = string | number;

export interface Area {
  'Area ID': string;
  'Area Name': string;
  Zone?: string;
  Description?: string;
}

export interface Animal {
  'Animal ID': string;
  Name: string;
  Species: string;
  Sex?: string;
  'Approx Age (yrs)'?: Cell;
  'Approx Birth Date'?: Cell;
  'Colour / Markings'?: string;
  'Area ID': string;
  Status: string;
  Sterilised?: string;
  'Sterilisation Date'?: string;
  'Ear Notch'?: string;
  'Rabies Vaccine Date'?: string;
  'Deworming Date'?: string;
  Temperament?: string;
  Caretaker?: string;
  'Caretaker Phone'?: Cell;
  Notes?: string;
  'Added On'?: string;
}

export interface Case {
  'Case ID': string;
  'Animal ID': string;
  'Date Reported': string;
  'Problem Type': string;
  Description?: string;
  Severity: string;
  'Case Status': string;
  'Vet / Clinic'?: string;
  /** On campus or With vet. Blank means on campus. Needs the Care Location column in the Cases sheet. */
  'Care Location'?: string;
  'Vet Admitted Date'?: string;
  'Expected Back Date'?: string;
  'Reported By'?: string;
  'Date Closed'?: string;
  'Other Cost (INR)'?: Cell;
  Notes?: string;
}

export interface Med {
  'Med ID': string;
  'Case ID': string;
  Medicine: string;
  Dose?: string;
  Route?: string;
  'Times per Day'?: Cell;
  Timing?: string;
  'Start Date'?: string;
  'No. of Days'?: Cell;
  'Cost (INR)'?: Cell;
  Notes?: string;
}

export interface CaseUpdate {
  'Update ID': string;
  'Case ID': string;
  Date: string;
  Update: string;
  By?: string;
}

export interface Photo {
  'Photo ID': string;
  'Animal ID': string;
  'Case ID'?: string;
  'Photo URL': string;
  Caption?: string;
  'Date Taken'?: string;
  Primary?: string;
  'Uploaded By'?: string;
}

export type Lists = Record<string, string[]>;

export interface DB {
  areas: Area[];
  animals: Animal[];
  cases: Case[];
  meds: Med[];
  updates: CaseUpdate[];
  photos: Photo[];
  lists: Lists;
  canEdit: boolean;
}

export type TableKey = 'animals' | 'areas' | 'cases' | 'meds' | 'updates' | 'photos';
export type Draft = Record<string, Cell>;
export type SaveItem = [TableKey, Draft];

export interface SaveResult {
  ids: string[];
  data: DB;
}

export interface LoginResult {
  token: string;
  data: DB;
}

export interface PhotoUpload {
  animalId: string;
  caseId?: string;
  caption?: string;
  date?: string;
  by?: string;
  primary?: boolean;
  dataUrl: string;
}

export interface Api {
  getAll(token: string): Promise<DB>;
  login(password: string): Promise<LoginResult>;
  logout(token: string): Promise<DB>;
  saveMany(token: string, items: SaveItem[]): Promise<SaveResult>;
  uploadPhoto(token: string, photo: PhotoUpload): Promise<SaveResult>;
  setPrimaryPhoto(token: string, photoId: string): Promise<SaveResult>;
}
