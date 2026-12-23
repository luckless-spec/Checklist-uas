#!/usr/bin/env python3
"""Crea un paquete de documentación (.uasdocs) para importarlo en la pestaña Documentación.

Uso:  python3 tools/pack_docs.py lista.json salida.uasdocs

lista.json (NO se guarda en el repositorio: contiene datos personales):
{
  "docs": [
    {"id": "reg-easa", "caduca": "2029-02-11", "ref": "...", "notas": "...",
     "archivos": ["/ruta/Registro_EASA.pdf"]},
    {"id": "coord-leoa", "slot": "coord", "tipo": "Aeródromo", "nombre": "Aeródromo El Moral (LEOA)",
     "validez": "Indefinida", "earo": false, "notas": "...", "archivos": ["/ruta/acuerdo.pdf"]}
  ]
}
Los «id» fijos son los de SECCIONES en docs.js. Sin «caduca», se muestra «validez» (o «Sin caducidad»).

Opcional, la flota de drones de los formatos 03 y 04 (casilla → número de serie y número de dron):
  "flota": {"M350_1": {"serie": "...", "num": "1"}, "M3T_01": {"serie": "...", "num": "3"}, ...}
Las casillas son las de UAS_SLOTS en schema.js. «docs» puede ir vacío para un paquete solo con la flota.

Formato: "UASDOCS1" + longitud de la cabecera (uint32 little endian) + cabecera JSON UTF-8 + datos.
"""
import json
import mimetypes
import os
import struct
import sys
from datetime import datetime, timezone


def main(lista, salida):
    with open(lista, encoding='utf-8') as f:
        entrada = json.load(f)
    docs, files, datos = [], [], []
    off = 0
    ahora = datetime.now(timezone.utc).isoformat()
    for i, d in enumerate(entrada.get('docs', [])):
        meta = []
        for j, ruta in enumerate(d.get('archivos', [])):
            with open(ruta, 'rb') as fh:
                b = fh.read()
            fid = f"p-{d['id']}-{j}"
            tipo = mimetypes.guess_type(ruta)[0] or 'application/octet-stream'
            nombre = d.get('nombres', [None] * 99)[j] or os.path.basename(ruta)
            meta.append({'fid': fid, 'name': nombre, 'type': tipo, 'size': len(b)})
            files.append({'fid': fid, 'name': nombre, 'type': tipo, 'size': len(b), 'offset': off})
            datos.append(b)
            off += len(b)
        doc = {k: v for k, v in d.items() if k not in ('archivos', 'nombres')}
        doc.setdefault('slot', d['id'])
        doc.setdefault('caduca', '')
        doc['files'] = meta
        doc['updated'] = ahora
        docs.append(doc)
    cab = {'v': 1, 'creado': ahora, 'docs': docs, 'files': files}
    if entrada.get('flota'):
        cab['flota'] = {'drones': {k: {'serie': v.get('serie', ''), 'num': str(v.get('num', '') or '')} for k, v in entrada['flota'].items()}}
    cab = json.dumps(cab, ensure_ascii=False).encode('utf-8')
    with open(salida, 'wb') as out:
        out.write(b'UASDOCS1')
        out.write(struct.pack('<I', len(cab)))
        out.write(cab)
        for b in datos:
            out.write(b)
    fl = len(entrada.get('flota') or {})
    print(f'{salida}: {len(docs)} documentos, {len(files)} archivos, flota {fl} casillas, {os.path.getsize(salida) / 1e6:.1f} MB')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
