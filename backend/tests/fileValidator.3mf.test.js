const AdmZip = require('adm-zip');
const { parseAndValidate3dModel } = require('../src/utils/fileValidator');

function buildProductionExtension3mf() {
  const zip = new AdmZip();

  // Archivo raiz 3D/3dmodel.model SIN vertices ni triangulos (solo referencia a 3D/Objects/object_1.model)
  const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
       xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <resources>
    <object id="2" type="model">
      <components>
        <component p:path="/3D/Objects/object_1.model" objectid="1" />
      </components>
    </object>
  </resources>
  <build>
    <item objectid="2" />
  </build>
</model>`;

  // Malla real dentro de 3D/Objects/object_1.model (caja 50x40x20 mm)
  const objectModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" type="model">
      <mesh>
        <vertices>
          <vertex x="0" y="0" z="0" />
          <vertex x="50" y="0" z="0" />
          <vertex x="50" y="40" z="0" />
          <vertex x="0" y="40" z="0" />
          <vertex x="0" y="0" z="20" />
          <vertex x="50" y="0" z="20" />
          <vertex x="50" y="40" z="20" />
          <vertex x="0" y="40" z="20" />
        </vertices>
        <triangles>
          <triangle v1="0" v2="2" v3="1" p1="0" />
          <triangle v1="0" v2="3" v3="2" />
          <triangle v1="4" v2="5" v3="6" />
          <triangle v1="4" v2="6" v3="7" />
          <triangle v1="0" v2="1" v3="5" />
          <triangle v1="0" v2="5" v3="4" />
          <triangle v1="2" v2="3" v3="7" />
          <triangle v1="2" v2="7" v3="6" />
          <triangle v1="1" v2="2" v3="6" />
          <triangle v1="1" v2="6" v3="5" />
          <triangle v1="3" v2="0" v3="4" />
          <triangle v1="3" v2="4" v3="7" />
        </triangles>
      </mesh>
    </object>
  </resources>
</model>`;

  zip.addFile('3D/3dmodel.model', Buffer.from(rootModelXml, 'utf8'));
  zip.addFile('3D/Objects/object_1.model', Buffer.from(objectModelXml, 'utf8'));
  return zip.toBuffer();
}

describe('Parser .3MF Production Extension (Bambu / Creality / OrcaSlicer)', () => {
  test('acepta .3MF multiparte donde 3D/3dmodel.model no tiene malla y la malla esta en 3D/Objects/', () => {
    const buffer = buildProductionExtension3mf();
    const meta = parseAndValidate3dModel(buffer, 'Japandi+Tray+Creality.3mf');
    expect(meta.format).toBe('3MF');
    expect(meta.triangles).toBe(12);
    expect(meta.dimensionsMm).toEqual({ x: 50, y: 40, z: 20 });
    expect(meta.dimensionsCm).toEqual({ x: 5, y: 4, z: 2 });
    expect(meta.volumeCm3).toBe(40);
    expect(meta.exceedsBed250mm).toBe(false);
  });

  test('acepta .3MF de alta densidad (> 50 MB descomprimido) sin saturar memoria', () => {
    const zip = new AdmZip();
    const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources><object id="1" type="model" /></resources>
</model>`;
    // Simula un .3MF de alta densidad (~60 MB de XML repetitivo que se comprime a < 100 KB en ZIP)
    const bigMeshXml = `<model unit="millimeter"><resources>${'<!--mesh-->'.repeat(5_500_000)}</resources></model>`;
    zip.addFile('3D/3dmodel.model', Buffer.from(rootModelXml, 'utf8'));
    zip.addFile('3D/Objects/object_1.model', Buffer.from(bigMeshXml, 'utf8'));
    const buffer = zip.toBuffer();

    const meta = parseAndValidate3dModel(buffer, 'Bambu_Multicolor_16MB.3mf');
    expect(meta.format).toBe('3MF');
    expect(meta.highDetailMesh).toBe(true);
    expect(meta.exceedsBed250mm).toBe(false);
  });
});
