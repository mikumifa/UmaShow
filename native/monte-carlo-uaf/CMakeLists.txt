cmake_minimum_required(VERSION 3.21)
project(UmaShowMonteCarloUAF LANGUAGES CXX)

set(UMAAI_EXTERNAL "${CMAKE_CURRENT_SOURCE_DIR}/../monte-carlo-larc/External")
set(UAF_GAME_SOURCES
  GameDatabase/GameConstants.cpp
  GameDatabase/KnownSupportCards.cpp
  Game/Action.cpp
  Game/Game.cpp
  Game/Person.cpp
  SupportCard/CardEffect.cpp
)
set(UAF_SOURCES
  ${UAF_GAME_SOURCES}
  "${UMAAI_EXTERNAL}/mathFunctions.cpp"
  Game/Protocol.cpp
  NeuralNet/Evaluator.cpp
  NeuralNet/HandwrittenLogic.cpp
  NeuralNet/NNInput.cpp
  Search/Search.cpp
  Search/SearchParam.cpp
  SupportCard/SupportCard.cpp
  UmaShowUAFBridge.cpp
)

if(ANDROID)
  add_library(uaf SHARED ${UAF_SOURCES})
  target_compile_features(uaf PRIVATE cxx_std_17)
  target_compile_options(uaf PRIVATE -O2 -g0 -fexceptions -frtti)
  target_compile_definitions(uaf PRIVATE NDEBUG)
  target_include_directories(uaf PRIVATE "${UMAAI_EXTERNAL}")
  return()
endif()

set(UMASHOW_ONNXRUNTIME_ROOT "" CACHE PATH "ONNX Runtime package root")
find_path(UMASHOW_ONNXRUNTIME_INCLUDE_DIR onnxruntime_cxx_api.h
  PATHS "${UMASHOW_ONNXRUNTIME_ROOT}/include" NO_DEFAULT_PATH REQUIRED)
find_library(UMASHOW_ONNXRUNTIME_LIBRARY NAMES onnxruntime
  PATHS "${UMASHOW_ONNXRUNTIME_ROOT}/lib" NO_DEFAULT_PATH REQUIRED)
find_package(Threads REQUIRED)
add_executable(UmaShowMonteCarloUAF ${UAF_SOURCES} NeuralNet/Model_onnx.cpp Search/UafTree.cpp)
add_executable(UAFGameTest EXCLUDE_FROM_ALL
  tests/GameTest.cpp NeuralNet/HandwrittenLogic.cpp NeuralNet/NNInput.cpp
  Search/SearchParam.cpp ${UAF_GAME_SOURCES})
add_executable(UAFSupportTest EXCLUDE_FROM_ALL
  tests/SupportTest.cpp Game/Protocol.cpp SupportCard/SupportCard.cpp ${UAF_GAME_SOURCES})
target_compile_features(UAFSupportTest PRIVATE cxx_std_17)
target_include_directories(UAFSupportTest PRIVATE "${UMAAI_EXTERNAL}")
target_compile_features(UAFGameTest PRIVATE cxx_std_17)
target_include_directories(UAFGameTest PRIVATE "${UMAAI_EXTERNAL}")
target_compile_features(UmaShowMonteCarloUAF PRIVATE cxx_std_17)
target_compile_definitions(UmaShowMonteCarloUAF PRIVATE NOMINMAX UNICODE _UNICODE)
target_include_directories(UmaShowMonteCarloUAF PRIVATE
  "${UMAAI_EXTERNAL}" "${UMASHOW_ONNXRUNTIME_INCLUDE_DIR}")
target_link_libraries(UmaShowMonteCarloUAF PRIVATE
  Threads::Threads "${UMASHOW_ONNXRUNTIME_LIBRARY}")

if(MSVC)
  target_compile_options(UAFGameTest PRIVATE /utf-8 /Zc:__cplusplus)
  target_compile_options(UAFSupportTest PRIVATE /utf-8 /Zc:__cplusplus)
  target_compile_options(UmaShowMonteCarloUAF PRIVATE /utf-8 /Zc:__cplusplus)
  set_target_properties(UmaShowMonteCarloUAF PROPERTIES
    MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>"
    INTERPROCEDURAL_OPTIMIZATION_RELEASE TRUE)
endif()

set(UAF_OUTPUT "${CMAKE_CURRENT_SOURCE_DIR}/../../assets/native")
set(UAF_RPATH "$ORIGIN")
if(APPLE)
  set(UAF_OUTPUT "${CMAKE_CURRENT_SOURCE_DIR}/../../tmp/native/monte-carlo-uaf-darwin")
  set(UAF_RPATH "@loader_path")
endif()
set(UMASHOW_NATIVE_OUTPUT "${UAF_OUTPUT}" CACHE PATH "UAF worker output")
set_target_properties(UmaShowMonteCarloUAF PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${UMASHOW_NATIVE_OUTPUT}/$<0:>"
  BUILD_WITH_INSTALL_RPATH TRUE INSTALL_RPATH "${UAF_RPATH}")
file(GLOB UAF_RUNTIME_FILES
  "${UMASHOW_ONNXRUNTIME_ROOT}/lib/*.dll"
  "${UMASHOW_ONNXRUNTIME_ROOT}/lib/libonnxruntime.so*")
if(APPLE)
  file(GLOB UAF_RUNTIME_FILES "${UMASHOW_ONNXRUNTIME_ROOT}/lib/libonnxruntime*.dylib")
  list(APPEND UAF_RUNTIME_FILES "${CMAKE_CURRENT_SOURCE_DIR}/../../assets/native/UAF-V1-residual-frozen128.onnx")
endif()
foreach(runtime IN LISTS UAF_RUNTIME_FILES)
  add_custom_command(TARGET UmaShowMonteCarloUAF POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${runtime}" "${UMASHOW_NATIVE_OUTPUT}"
    VERBATIM)
endforeach()
