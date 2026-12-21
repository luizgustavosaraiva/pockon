cmake_minimum_required(VERSION 3.22)
# The firmware's version: the release's (POCKON_VERSION, set by .github/workflows/release.yml from the tag), or
# 0.0.0-dev on a computer, so a gadget with a build of your own is always offered the latest release.
if(DEFINED ENV{POCKON_VERSION})
  set(PROJECT_VER "$ENV{POCKON_VERSION}")
else()
  set(PROJECT_VER "0.0.0-dev")
endif()
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(pockon_ui)
