"""Read only the four advisor inputs from a bounded central SCADA workbook."""
from contextlib import closing
import io
import json
import os
import sys
import zipfile

os.environ["OPENPYXL_LXML"] = "False"
import openpyxl
from openpyxl.xml import DEFUSEDXML

def read_report(blob):
    if not DEFUSEDXML or len(blob) > 32_000_000:
        raise ValueError("Invalid workbook or XML reader")
    buf = io.BytesIO(blob)
    with zipfile.ZipFile(buf) as archive:
        if len(archive.infolist()) > 500 or sum(f.file_size for f in archive.infolist()) > 100_000_000:
            raise ValueError("Workbook over limit")
    with closing(openpyxl.load_workbook(buf, read_only=True, data_only=True, keep_links=False)) as book:
        ws = book["Temp Data"]
        if ws.max_row > 20000 or ws.max_column > 120:
            raise ValueError("Unexpected worksheet size")
        head, *rows = ws.values
        # Since v169 the site also writes four DCS columns after "Pre-reformer Outlet". The advisor
        # reads the TST and burner columns by their older positions, so drop those four when present.
        extra = ("Combustion Air Flow (Nm3/h)", "Process Steam Flow (kg/h)", "Stack Temp (degC)", "Comb. Air Inlet Temp (degC)")
        if tuple(head[18:22]) == extra:
            head = head[:18] + head[22:]
            rows = [r[:18] + r[22:] for r in rows]
        if (head[0] != "Date/Time" or head[15] != "NG Fuel Flow (Nm3/h)" or
            list(head[18:78]) != [f"{n} PH{i}" for n in ("AB Bot","CD Bot","AB Top","CD Top") for i in range(1,16)]
            or list(head[78:81]) != ["Burner Snapshot JSON","Burner Opening Snapshot JSON","Burners Recorded"]
            or (len(head) > 81 and head[81] != "Advisor audit")):
            raise ValueError("Mismatched survey columns")
        settings = {"composition": {}, "componentNcv": {}, "naphtha": {}, "hgu": {}}
        for label, group, key, value, *_ in list(book["Reformer Settings"].values)[1:]:
            if group == "gas":
                settings["componentNcv"][key] = value
            elif label == "Gas Composition" and group in ("psa1","psa2","ng"):
                settings["composition"].setdefault(group, {})[key] = value
            elif group in ("hgu", "naphtha"):
                settings[group][key] = value
        if settings["hgu"].get("mode") not in ("ng", "naphtha") or len(settings["composition"]) != 3:
            raise ValueError("Incomplete gas or feed settings")
        clean = {wall:{} for wall in "ABCD"}
        for wall, row, b, d in list(book["Cleaning History"].values)[1:]:
            if wall in clean:
                clean[wall].setdefault(row+b, []).append(d)
        for wall in clean:
            for row,*values in list(book["Cleaning Wall "+wall].values)[1:]:
                for i,d in enumerate(values,1):
                    if d and d != "—":
                        dates = clean[wall].setdefault(row+"B"+str(i), [])
                        if d not in dates:
                            dates.append(d)
    return dict(rows=[x for x in rows if x[0]], settings=settings, clean=clean)

if __name__ == "__main__":
    try:
        json.dump(read_report(sys.stdin.buffer.read(32_000_001)),sys.stdout,allow_nan=False)
    except Exception:
        sys.exit("Cannot read the advisor workbook")
