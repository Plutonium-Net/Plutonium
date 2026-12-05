#!/bin/sh
# desktopRuntime/CompileEPK.jar is a gitignored upstream artifact and is not
# present in a fresh clone, so fall back to the bundled Python EPK v2.0 writer.
if [ -f "desktopRuntime/CompileEPK.jar" ]; then
    java -jar "desktopRuntime/CompileEPK.jar" "desktopRuntime/resources" "javascript/assets.epk"
else
    python compile-epk.py
fi