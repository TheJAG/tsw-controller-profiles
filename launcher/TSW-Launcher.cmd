@echo off
rem Double-click this file to sync the controller profiles and start the TSW Controller App, TSW Route Guides and TSW.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0TSW-Launcher.ps1" %*
