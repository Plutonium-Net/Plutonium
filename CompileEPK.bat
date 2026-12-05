@echo off
title epkcompiler
echo compiling, please wait...
if exist "desktopRuntime\CompileEPK.jar" (
    java -jar "desktopRuntime\CompileEPK.jar" "desktopRuntime\resources" "javascript\assets.epk"
) else (
    rem CompileEPK.jar is a gitignored upstream artifact, use the Python writer
    python compile-epk.py
)
echo finished compiling epk
pause
