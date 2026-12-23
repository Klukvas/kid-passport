import os,glob
from fontTools.ttLib import TTFont
need="ґєіїҐЄІЇąćęłńóśźżĄĆĘŁŃÓŚŹŻ’—–№«»„”$…·"
bad=0
for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)),'*','*.ttf'))):
    cmap=TTFont(f).getBestCmap()
    miss=[c for c in need if ord(c) not in cmap]
    uk="абвгґдеєжзиіїйклмнопрстуфхцчшщьюя"; miss+=[c for c in uk+uk.upper() if ord(c) not in cmap]
    bad+=bool(miss)
    print(f.split('fonts/')[1], 'OK' if not miss else 'MISSING '+''.join(miss))
print('files with gaps:',bad)
