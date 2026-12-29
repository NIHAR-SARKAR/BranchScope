from PIL import Image, ImageDraw

size = 128
img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

r = 12
coords = [
    (32, 32, '#58a6ff'),
    (96, 32, '#f85149'),
    (32, 96, '#3fb950'),
    (96, 96, '#d2a8ff'),
]

for x, y, color in coords:
    draw.ellipse([x - r, y - r, x + r, y + r], fill=color)

line_width = 6
draw.line([(32, 44), (32, 84)], fill='#58a6ff', width=line_width)
draw.line([(96, 44), (96, 84)], fill='#f85149', width=line_width)
draw.line([(32, 96), (84, 96)], fill='#3fb950', width=line_width)
# branch from (96,32) to (44,32) then down to (32,64)
draw.line([(96, 32), (44, 32)], fill='#f85149', width=line_width)
draw.line([(44, 32), (44, 64), (32, 64)], fill='#f85149', width=line_width)

img.save('branchscope-icon.png')
print('Generated branchscope-icon.png')
