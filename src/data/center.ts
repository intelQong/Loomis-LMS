// Your center's details. Shown on the student Contact page, the maintenance page and printed receipts.
export interface CenterDetails {
  name: string;
  address: string;
  email: string;
  phone: string;
  whatsapp: string;
  currency: string;
}

export const CENTER: CenterDetails = {
  name: 'Loomis Learning Center',
  address: 'Street Address, City, Country',
  email: 'contact@example.com',
  phone: '+880 1000-000000',
  whatsapp: '8801000000000',
  currency: '৳'
};
