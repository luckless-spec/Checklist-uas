# Genera positions.js a partir de los campos de formulario de las plantillas PDF (Edición 4).
# Las casillas de aeronave de los formatos 03 y 04 se llaman por su posición (M350_1, M3T_01…, M4TD_1):
# los números de serie no están en las plantillas ni en el repositorio. tools/uas_texto.json guarda dónde
# se escribe cada número de serie al generar el PDF (centro, línea base, tamaño y negrita).
import json, sys, pypdf
out = {}
for form in ['01', '02', '03', '04', '05']:
    r = pypdf.PdfReader(f'templates/{form}.pdf')
    named, groups = {}, {}
    for pi, p in enumerate(r.pages):
        H = float(p.mediabox.height)
        for a in p.get('/Annots') or []:
            a = a.get_object()
            if a.get('/Subtype') != '/Widget': continue
            par = a.get('/Parent'); par = par.get_object() if par else None
            name = str(a.get('/T') or (par.get('/T') if par else ''))
            x0, y0, x1, y1 = [round(float(v), 1) for v in a['/Rect']]
            on = None
            ap = a.get('/AP')
            if ap and '/N' in ap and (a.get('/FT') or (par.get('/FT') if par else None)) == '/Btn':
                on = [str(k)[1:] for k in ap['/N'].keys() if k != '/Off'][0]
            w = dict(p=pi, x=x0, top=round(H - y1, 1), w=round(x1 - x0, 1), h=round(y1 - y0, 1))
            if on: w['on'] = on
            if name.isdigit():  # filas Sí/No/N/A o Correcto/Incorrecto/N/A sin nombre propio
                groups.setdefault((pi, w['top']), []).append(w)
            else:
                named.setdefault(name, []).append(w)
    rows = []
    for (pi, top), ws in sorted(groups.items()):
        ws.sort(key=lambda w: w['x'])
        rows.append(dict(p=pi, top=top, xs=[w['x'] for w in ws]))
    out[form] = dict(named=named, rows=rows)
texto = json.load(open('tools/uas_texto.json', encoding='utf-8'))
for form, anclas in texto.items():
    out[form]['uasText'] = {a['slot']: dict(cx=a['cx'], y=a['y'], size=a['size'], bold=a['bold']) for a in anclas}
src = '// Generado por tools/gen_positions.py a partir de las plantillas (Edición 4). No editar a mano.\nexport const POS = ' + json.dumps(out, ensure_ascii=False) + ';\n'
open('positions.js', 'w').write(src)
for f, v in out.items(): print(f, len(v['named']), 'named', len(v['rows']), 'rows', len(v.get('uasText', {})), 'uasText')
