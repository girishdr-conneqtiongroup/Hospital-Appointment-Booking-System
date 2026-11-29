import globalNetworkHeroImg from '../assets/images/global_network_hero_1795955352563.jpg';
import indiaHospitalImg from '../assets/images/country_india_hospital_1795955353136.jpg';
import uaeClinicImg from '../assets/images/country_uae_clinic_1795955353274.jpg';
import singaporeHubImg from '../assets/images/country_singapore_hub_1795955353800.jpg';
import ukHarleyImg from '../assets/images/country_uk_harley_1795955354347.jpg';
import usaMedicalImg from '../assets/images/country_usa_medical_1795955354948.jpg';
import heroMedicalTeamImg from '../assets/images/hero_medical_team_1795880354682.jpg';
import roleDoctorCareImg from '../assets/images/role_doctor_care_1795880355932.jpg';

export const GLOBAL_HERO_IMAGE = globalNetworkHeroImg;
export const GLOBAL_TEAM_IMAGE = heroMedicalTeamImg;
export const GLOBAL_CLINICAL_IMAGE = roleDoctorCareImg;

const COUNTRY_IMAGES: Record<string, { src: string; alt: string; gradient: string }> = {
  IN: {
    src: indiaHospitalImg,
    alt: 'CarePulse India multispecialty flagship hospital campus',
    gradient: 'from-teal-700 to-emerald-900',
  },
  AE: {
    src: uaeClinicImg,
    alt: 'CarePulse UAE Dubai Healthcare City medical tower',
    gradient: 'from-sky-700 to-teal-900',
  },
  SG: {
    src: singaporeHubImg,
    alt: 'CarePulse Singapore Orchard biophilic specialist pavilion',
    gradient: 'from-emerald-700 to-teal-950',
  },
  GB: {
    src: ukHarleyImg,
    alt: 'CarePulse United Kingdom Harley Street medical clinic',
    gradient: 'from-slate-700 to-teal-900',
  },
  US: {
    src: usaMedicalImg,
    alt: 'CarePulse United States Midtown modern outpatient center',
    gradient: 'from-cyan-700 to-slate-900',
  },
};

export function getCountryVisual(countryCode?: string | null) {
  const code = String(countryCode || '').trim().toUpperCase();
  return (
    COUNTRY_IMAGES[code] || {
      src: globalNetworkHeroImg,
      alt: `CarePulse ${code || 'International'} medical center`,
      gradient: 'from-teal-800 to-slate-900',
    }
  );
}
