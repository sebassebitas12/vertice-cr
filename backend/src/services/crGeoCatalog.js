// Catálogo territorial oficial de Costa Rica (7 provincias, cantones principales y distritos)
const CR_GEO = [
  {
    name: 'San José',
    cantons: [
      {
        name: 'Desamparados',
        isGam: true,
        districts: ['Desamparados', 'San Miguel', 'San Juan de Dios', 'San Rafael Arriba', 'San Antonio', 'Frailes', 'Patarrá', 'San Cristóbal', 'Rosario', 'Damas', 'San Rafael Abajo', 'Gravilias', 'Los Guido'],
      },
      {
        name: 'San José',
        isGam: true,
        districts: ['Carmen', 'Merced', 'Hospital', 'Catedral', 'Zapote', 'San Francisco de Dos Ríos', 'Uruca', 'Mata Redonda', 'Pavas', 'Hatillo', 'San Sebastián'],
      },
      {
        name: 'Escazú',
        isGam: true,
        districts: ['Escazú', 'San Antonio', 'San Rafael'],
      },
      {
        name: 'Goicoechea',
        isGam: true,
        districts: ['Guadalupe', 'San Francisco', 'Calle Blancos', 'Mata de Plátano', 'Ipís', 'Rancho Redondo', 'Purral'],
      },
      {
        name: 'Santa Ana',
        isGam: true,
        districts: ['Santa Ana', 'Salitral', 'Pozos', 'Uruca', 'Piedades', 'Brasil'],
      },
      {
        name: 'Curridabat',
        isGam: true,
        districts: ['Curridabat', 'Granadilla', 'Sánchez', 'Tirrases'],
      },
      {
        name: 'Montes de Oca',
        isGam: true,
        districts: ['San Pedro', 'Sabanilla', 'Mercedes', 'San Rafael'],
      },
      {
        name: 'Moravia',
        isGam: true,
        districts: ['San Vicente', 'San Jerónimo', 'La Trinidad'],
      },
      {
        name: 'Tibás',
        isGam: true,
        districts: ['San Juan', 'Cinco Esquinas', 'Anselmo Llorente', 'León XIII', 'Colima'],
      },
      {
        name: 'Pérez Zeledón',
        isGam: false,
        districts: ['San Isidro de El General', 'Daniel Flores', 'Rivas', 'General', 'Platanares'],
      },
    ],
  },
  {
    name: 'Alajuela',
    cantons: [
      {
        name: 'Alajuela',
        isGam: true,
        districts: ['Alajuela', 'San José', 'Carrizal', 'San Antonio', 'Guácima', 'San Isidro', 'Sabanilla', 'San Rafael', 'Río Segundo', 'Desamparados', 'Turrúcares'],
      },
      {
        name: 'San Ramón',
        isGam: false,
        districts: ['San Ramón', 'Santiago', 'San Juan', 'Piedades Norte', 'San Rafael'],
      },
      {
        name: 'Grecia',
        isGam: true,
        districts: ['Grecia', 'San Isidro', 'San José', 'San Roque', 'Tacares', 'Puente de Piedra'],
      },
      {
        name: 'San Carlos',
        isGam: false,
        districts: ['Quesada', 'Florencia', 'Buenavista', 'Aguas Zarcas', 'La Fortuna', 'Pital'],
      },
    ],
  },
  {
    name: 'Cartago',
    cantons: [
      {
        name: 'Cartago',
        isGam: true,
        districts: ['Oriental', 'Occidental', 'Carmen', 'San Nicolás', 'Aguacaliente', 'Guadalupe', 'Corralillo', 'Tierra Blanca', 'Dulce Nombre'],
      },
      {
        name: 'La Unión',
        isGam: true,
        districts: ['Tres Ríos', 'San Diego', 'San Juan', 'San Rafael', 'Concepción', 'Dulce Nombre', 'San Ramón', 'Río Azul'],
      },
      {
        name: 'Paraíso',
        isGam: true,
        districts: ['Paraíso', 'Santiago', 'Orosi', 'Cachí', 'Llanos de Santa Lucía'],
      },
      {
        name: 'Turrialba',
        isGam: false,
        districts: ['Turrialba', 'La Suiza', 'Peralta', 'Santa Cruz', 'Pavones'],
      },
    ],
  },
  {
    name: 'Heredia',
    cantons: [
      {
        name: 'Heredia',
        isGam: true,
        districts: ['Heredia', 'Mercedes', 'San Francisco', 'Ulloa', 'Varablanca'],
      },
      {
        name: 'Belén',
        isGam: true,
        districts: ['San Antonio', 'La Ribera', 'La Asunción'],
      },
      {
        name: 'Santo Domingo',
        isGam: true,
        districts: ['Santo Domingo', 'San Vicente', 'San Miguel', 'Paracito', 'Santo Tomás', 'Santa Rosa'],
      },
      {
        name: 'San Pablo',
        isGam: true,
        districts: ['San Pablo', 'Rincón de Sabanilla'],
      },
      {
        name: 'Sarapiquí',
        isGam: false,
        districts: ['Puerto Viejo', 'La Virgen', 'Horquetas', 'Llanuras del Gaspar'],
      },
    ],
  },
  {
    name: 'Guanacaste',
    cantons: [
      {
        name: 'Liberia',
        isGam: false,
        districts: ['Liberia', 'Cañas Dulces', 'Mayorga', 'Nacascolo', 'Curubandé'],
      },
      {
        name: 'Nicoya',
        isGam: false,
        districts: ['Nicoya', 'Mansión', 'San Antonio', 'Quebrada Honda', 'Sámara', 'Nosara'],
      },
      {
        name: 'Santa Cruz',
        isGam: false,
        districts: ['Santa Cruz', 'Bolsón', 'Veintisiete de Abril', 'Tamarindo', 'Cabo Velas'],
      },
    ],
  },
  {
    name: 'Puntarenas',
    cantons: [
      {
        name: 'Puntarenas',
        isGam: false,
        districts: ['Puntarenas', 'Pitahaya', 'Chomes', 'Barranca', 'El Roble', 'Paquera', 'Cóbano'],
      },
      {
        name: 'Garabito',
        isGam: false,
        districts: ['Jacó', 'Tárcoles', 'Lagunillas'],
      },
      {
        name: 'Quepos',
        isGam: false,
        districts: ['Quepos', 'Savegre', 'Naranjito'],
      },
    ],
  },
  {
    name: 'Limón',
    cantons: [
      {
        name: 'Limón',
        isGam: false,
        districts: ['Limón', 'Valle La Estrella', 'Río Blanco', 'Matama'],
      },
      {
        name: 'Pococí',
        isGam: false,
        districts: ['Guápiles', 'Jiménez', 'Rita', 'Roxana', 'Cariari'],
      },
      {
        name: 'Talamanca',
        isGam: false,
        districts: ['Bratsi', 'Sixaola', 'Cahuita', 'Telire'],
      },
    ],
  },
];

function isGamLocation({ province, canton }) {
  const prov = CR_GEO.find(
    (p) => p.name.toLowerCase() === String(province || '').trim().toLowerCase()
  );
  if (!prov) {
    return false;
  }
  const cant = prov.cantons.find(
    (c) => c.name.toLowerCase() === String(canton || '').trim().toLowerCase()
  );
  return cant ? Boolean(cant.isGam) : false;
}

module.exports = {
  CR_GEO,
  isGamLocation,
};
