"""Rebuild only the browser's fictitious E06 lesson. Review both renders before changing allowlists."""
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfWriter
from pypdf.generic import (ArrayObject, DecodedStreamObject, DictionaryObject, NameObject,
                           NumberObject, RectangleObject, TextStringObject)


def names(**items):
    return DictionaryObject({NameObject('/' + k): v for k, v in items.items()})


def exercise():
    writer = PdfWriter()
    writer.add_metadata({'/Author': 'PRIVATE-AUTHOR', '/Title': 'Synthetic reading exercise'})
    font = names(Type=NameObject('/Font'), Subtype=NameObject('/Type1'), BaseFont=NameObject('/Helvetica'))
    for index, passage in enumerate((
        ('A storm broke the garden gate.', 'Mia found a hammer in the shed.'),
        ('Mia fixed the gate before sunset.', 'The rabbits were safe inside.'),
    ), 1):
        # A lossless 1-bit page avoids platform-specific text rasterization outside the masks.
        sheet = Image.new('1', (800, 420), 1)
        draw = ImageDraw.Draw(sheet)
        for x, field in [(24, 'Name: Sam Example'), (340, 'Class: 2A'), (600, 'Score: 8/10')]:
            draw.text((x, 25), field, font=ImageFont.load_default(size=27), fill=0)
        for y, sentence in zip((142, 245), passage):
            draw.text((28, y), sentence, font=ImageFont.load_default(size=38), fill=0)
        image = DecodedStreamObject()
        image.set_data(sheet.tobytes())
        image.update(names(Type=NameObject('/XObject'), Subtype=NameObject('/Image'),
                           Width=NumberObject(800), Height=NumberObject(420),
                           BitsPerComponent=NumberObject(1), ColorSpace=NameObject('/DeviceGray')))
        page = writer.add_blank_page(800, 420)
        page[NameObject('/Resources')] = names(XObject=names(Scan=writer._add_object(image.flate_encode())),
                                               Font=names(F1=font))
        text = DecodedStreamObject()
        stream = b'q 800 0 0 420 0 0 cm /Scan Do Q'
        if index == 2:
            stream += b'\nBT /F1 20 Tf 3 Tr 24 90 Td (PRIVATE-HIDDEN-TEXT) Tj ET'
            note = names(Type=NameObject('/Annot'), Subtype=NameObject('/Text'),
                         Rect=RectangleObject([10, 22, 70, 80]), Contents=TextStringObject('PRIVATE-NOTE'))
            field = names(Type=NameObject('/Annot'), Subtype=NameObject('/Widget'),
                          Rect=RectangleObject([100, 25, 500, 80]), FT=NameObject('/Tx'),
                          T=TextStringObject('Learner'), V=TextStringObject('PRIVATE-IDENTITY'))
            ref = writer._add_object(field)
            page[NameObject('/Annots')] = ArrayObject([writer._add_object(note), ref])
            writer.root_object[NameObject('/AcroForm')] = names(Fields=ArrayObject([ref]))
        text.set_data(stream)
        page[NameObject('/Contents')] = writer._add_object(text)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


if __name__ == '__main__':
    path = Path(__file__).resolve().parents[1] / 'src/lib/pdf-exercise.json'
    path.write_text(json.dumps({'pdf': base64.b64encode(exercise()).decode()}) + '\n')
