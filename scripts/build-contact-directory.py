"""Extract location facts from an explicitly obtained NTI Contact Us page."""
import hashlib
import json
import re
import sys
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

class Contact(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.legend = self.branch = self.label = ''
        self.address = []
        self.in_legend = self.location = self.in_span = False
        self.rows = []
    def handle_starttag(self, tag, attrs):
        if tag == 'legend':
            self.in_legend = True
            self.legend = ''
        elif tag == 'i' and 'fa-location-dot' in dict(attrs).get('class', '').split():
            self.location, self.address, self.label = True, [], ''
        elif tag == 'span' and self.location:
            self.in_span = True
    def handle_endtag(self, tag):
        if tag == 'legend':
            self.in_legend = False
            self.branch = self.legend.strip()
        elif tag == 'span':
            self.in_span = False
        elif tag == 'div' and self.location:
            address = ' '.join(' '.join(self.address).split())
            name = self.label.strip(': ') if self.branch.lower() == 'creativa' else self.branch
            if name and address:
                self.rows.append((name, self.branch, address))
            self.location = False
    def handle_data(self, data):
        if self.in_legend:
            self.legend += data
        elif self.location:
            if self.in_span:
                self.label += data
            else:
                self.address.append(data)

ALIASES = {
    'Nasr City':['مدينة نصر'], 'Smart Village':['القرية الذكية','قرية ذكية'],
    'New Capital':['العاصمة الإدارية','مدينة المعرفة','Knowledge City'],
    'NTI Giza':['الجيزة','جيزة'],
    'NTI Monufia':['Menoufia','Menofia','Monofiya','المنوفية','منوفية','شبين الكوم','Shebin El Kom'],
    'NTI Mansoura':['المنصورة','المنصوره','Mansura'],
    'NTI Alexandria':['Alexandria','Alex','الإسكندرية','اسكندرية'],
    'NTI Bani sweif':['Beni Suef','Bani Suef','بني سويف','بنى سويف'],
    'NTI Minya':['المنيا','Minia'], 'NTI Qena':['قنا'], 'NTI Sohag':['سوهاج'],
    'NTI Aswan':['أسوان'], 'NTI New Valley':['الوادي الجديد','الوادى الجديد','الخارجة'],
    'NTI Banha':['بنها','القليوبية','Benha'], 'NTI Port Said':['بورسعيد','بور سعيد','بورفؤاد','Port Fouad'],
    'NTI Fayoum':['الفيوم','Faiyum'], 'NTI Asyut':['أسيوط','Assiut']
}
if __name__ == '__main__':
    payload = Path(sys.argv[1]).read_bytes()
    source_date = date.fromisoformat(sys.argv[2]).isoformat()
    parser = Contact()
    parser.feed(payload.decode('utf-8'))
    rows = []
    for name, branch, address in parser.rows:
        if name not in ALIASES:
            continue
        key = re.sub('[^a-z0-9]+', '-', name.lower().removeprefix('nti ')).strip('-')
        rows.append({'id':'location:'+key,'type':'location','factType':'address',
          'programId':'dey-creativa' if branch=='Creativa' else None,
          'name':name,'aliases':[name.removeprefix('NTI '),*ALIASES[name]],
          'evidenceText':address,'sourceUrl':'https://www.nti.sci.eg/contact_us.html',
          'observedOn':source_date,'validThrough':None,'verification':'official_address_observed'})
    assert len(rows) >= 10 and len(rows) == len({r['id'] for r in rows})
    print(json.dumps({'sourceSha256':hashlib.sha256(payload).hexdigest(),'records':rows},ensure_ascii=False,indent=2))
