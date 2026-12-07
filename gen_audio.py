import os
import re

import pyttsx3

from app import LESSONS

OUT = os.path.join("web", "audio")
os.makedirs(OUT, exist_ok=True)

eng = pyttsx3.init()
for v in eng.getProperty("voices"):
    if re.search(r"Zira|David", v.name):
        eng.setProperty("voice", v.id)
        break
eng.setProperty("rate", 165)

for target, _ in LESSONS:
    slug = re.sub(r"[^a-z0-9]+", "-", target.lower()).strip("-")
    path = os.path.join(OUT, slug + ".wav")
    eng.save_to_file(target, path)
    print("->", path)
eng.runAndWait()
print("Selesai.")