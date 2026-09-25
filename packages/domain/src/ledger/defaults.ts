/**
 * Initial categories (spec §30). Seeded once per workspace; users can rename,
 * recolour, re-icon, nest or delete them afterwards.
 */
export interface DefaultCategory {
  readonly name: string;
  readonly kind: 'EXPENSE' | 'INCOME';
  readonly icon: string;
  readonly color: string;
  readonly children?: readonly Omit<DefaultCategory, 'children' | 'kind'>[];
  /** Lower-case keywords used by quick entry to recognise this category. */
  readonly keywords?: readonly string[];
}

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  {
    name: 'Comida',
    kind: 'EXPENSE',
    icon: '🍽️',
    color: '#E07A5F',
    keywords: ['comida', 'almuerzo', 'desayuno', 'lunch'],
    children: [
      { name: 'Restaurantes', icon: '🍔', color: '#E07A5F', keywords: ['restaurante', 'restaurantes', 'cena', 'cenando', 'cenar', 'tacos', 'starbucks', 'cafe', 'café', 'carls', "carl's jr", 'mcdonalds', 'sushi', 'pizza', 'burger'] },
      { name: 'Supermercado', icon: '🛒', color: '#81B29A', keywords: ['super', 'supermercado', 'despensa', 'costco', 'heb', 'walmart', 'soriana', 'chedraui', 'sams', "sam's", 'la comer', 'oxxo'] },
    ],
  },
  {
    name: 'Transporte',
    kind: 'EXPENSE',
    icon: '🚗',
    color: '#3D5A80',
    keywords: ['transporte', 'estacionamiento', 'caseta', 'metro', 'camion'],
    children: [
      { name: 'Gasolina', icon: '⛽', color: '#3D5A80', keywords: ['gasolina', 'gas', 'pemex', 'shell', 'bp', 'combustible'] },
      { name: 'Uber / Taxi', icon: '🚕', color: '#3D5A80', keywords: ['uber', 'didi', 'taxi', 'cabify', 'indrive'] },
    ],
  },
  { name: 'Vivienda', kind: 'EXPENSE', icon: '🏠', color: '#6D597A', keywords: ['renta', 'hipoteca', 'vivienda', 'mantenimiento'] },
  { name: 'Servicios', kind: 'EXPENSE', icon: '💡', color: '#F2CC8F', keywords: ['luz', 'agua', 'internet', 'telefono', 'teléfono', 'cfe', 'telmex', 'izzi', 'totalplay', 'celular'] },
  { name: 'Salud', kind: 'EXPENSE', icon: '🩺', color: '#E63946', keywords: ['farmacia', 'doctor', 'medico', 'médico', 'salud', 'dentista', 'hospital'] },
  { name: 'Gimnasio', kind: 'EXPENSE', icon: '🏋️', color: '#2A9D8F', keywords: ['gym', 'gimnasio', 'smart fit', 'smartfit'] },
  { name: 'Compras', kind: 'EXPENSE', icon: '🛍️', color: '#F4A261', keywords: ['compras', 'ropa', 'amazon', 'liverpool', 'mercado libre', 'zara', 'shein'] },
  { name: 'Tecnología', kind: 'EXPENSE', icon: '💻', color: '#457B9D', keywords: ['tecnologia', 'tecnología', 'apple', 'computadora', 'celular nuevo'] },
  { name: 'Entretenimiento', kind: 'EXPENSE', icon: '🎬', color: '#9B5DE5', keywords: ['cine', 'entretenimiento', 'concierto', 'juegos', 'bar'] },
  { name: 'Suscripciones', kind: 'EXPENSE', icon: '🔁', color: '#9B5DE5', keywords: ['netflix', 'spotify', 'icloud', 'disney', 'hbo', 'max', 'youtube', 'prime', 'suscripcion', 'suscripción', 'chatgpt'] },
  { name: 'Viajes', kind: 'EXPENSE', icon: '✈️', color: '#00B4D8', keywords: ['viaje', 'vuelo', 'hotel', 'airbnb', 'aeromexico', 'volaris', 'vivaaerobus'] },
  { name: 'Educación', kind: 'EXPENSE', icon: '📚', color: '#588157', keywords: ['colegiatura', 'curso', 'libros', 'escuela', 'educacion', 'educación'] },
  { name: 'Mascotas', kind: 'EXPENSE', icon: '🐾', color: '#BC6C25', keywords: ['veterinario', 'mascota', 'croquetas', 'petco'] },
  { name: 'Regalos', kind: 'EXPENSE', icon: '🎁', color: '#FF006E', keywords: ['regalo', 'regalos'] },
  { name: 'Finanzas', kind: 'EXPENSE', icon: '🏦', color: '#495057', keywords: ['comision', 'comisión', 'intereses', 'anualidad', 'banco'] },
  { name: 'Impuestos', kind: 'EXPENSE', icon: '🧾', color: '#6C757D', keywords: ['impuesto', 'impuestos', 'sat', 'predial', 'tenencia'] },
  { name: 'Ahorro', kind: 'EXPENSE', icon: '🐷', color: '#2A9D8F', keywords: ['ahorro'] },
  { name: 'Otros', kind: 'EXPENSE', icon: '•', color: '#ADB5BD', keywords: ['otros'] },
  { name: 'Salario', kind: 'INCOME', icon: '💼', color: '#2A9D8F', keywords: ['nomina', 'nómina', 'sueldo', 'salario', 'quincena'] },
  { name: 'Freelance', kind: 'INCOME', icon: '🧑‍💻', color: '#2A9D8F', keywords: ['freelance', 'honorarios', 'proyecto', 'cliente'] },
  { name: 'Reembolsos', kind: 'INCOME', icon: '↩️', color: '#2A9D8F', keywords: ['reembolso', 'devolucion', 'devolución'] },
  { name: 'Otros ingresos', kind: 'INCOME', icon: '➕', color: '#2A9D8F', keywords: ['venta', 'regalo recibido', 'premio'] },
];

/** Flattened keyword → category-name map used by quick entry. */
export function defaultKeywordIndex(): Map<string, string> {
  const index = new Map<string, string>();
  for (const c of DEFAULT_CATEGORIES) {
    for (const k of c.keywords ?? []) index.set(k, c.name);
    for (const child of c.children ?? []) for (const k of child.keywords ?? []) index.set(k, child.name);
  }
  return index;
}
