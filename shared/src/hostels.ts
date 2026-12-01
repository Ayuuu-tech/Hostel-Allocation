import type { Gender } from './enums';

export interface HostelCatalogEntry {
  code: string;
  name: string;
  gender: Gender;
}

/** The 8 BMU hostels. Gender segregation is a hard rule — there is no co-ed hostel. */
export const HOSTELS: readonly HostelCatalogEntry[] = Object.freeze([
  { code: 'BSH', name: 'Bhagat Singh Hostel', gender: 'male' },
  { code: 'RTH', name: 'Ratan Tata Hostel', gender: 'male' },
  { code: 'APTA', name: 'Apartment A', gender: 'male' },
  { code: 'APTB', name: 'Apartment B', gender: 'male' },
  { code: 'MAITRI', name: 'Maitri Hostel', gender: 'male' },
  { code: 'GARGI', name: 'Gargi Hostel', gender: 'female' },
  { code: 'KCH', name: 'KCH', gender: 'female' },
  { code: 'APJ', name: 'APJ Abdul Kalam Hostel', gender: 'female' },
]);
