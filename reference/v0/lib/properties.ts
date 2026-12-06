export type PropertySummary = {
  id: string;
  name: string;
  location: string;
};

// Demo records only. Replace with a real property service when the backend exists.
const DEMO_PROPERTIES: readonly PropertySummary[] = [
  { id: 'PI-02481', name: 'Moss House', location: 'Kalyani Nagar, Pune' },
  { id: 'PI-01892', name: 'The Courtyard Apartment', location: 'Indiranagar, Bengaluru' },
  { id: 'PI-03114', name: 'Riverside Plot', location: 'Aluva, Kochi' },
  { id: 'PI-04203', name: 'Fern Row House', location: 'Whitefield, Bengaluru' },
];

export function getPropertyById(id: string): PropertySummary | undefined {
  return DEMO_PROPERTIES.find((property) => property.id === id);
}
