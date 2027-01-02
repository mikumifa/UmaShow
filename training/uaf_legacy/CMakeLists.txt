cmake_minimum_required(VERSION 3.12)
project(UAFEnvironment LANGUAGES CXX)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

set(UAF "${CMAKE_CURRENT_SOURCE_DIR}/../../native/monte-carlo-uaf")
set(UAF_ENGINE_SOURCES
  "${UAF}/Game/Action.cpp"
  "${UAF}/Game/Game.cpp"
  "${UAF}/Game/Person.cpp"
  "${UAF}/GameDatabase/GameConstants.cpp"
  "${UAF}/GameDatabase/KnownSupportCards.cpp"
  "${UAF}/NeuralNet/NNInput.cpp"
  "${UAF}/NeuralNet/HandwrittenLogic.cpp"
  "${UAF}/Search/SearchParam.cpp"
  "${UAF}/SupportCard/CardEffect.cpp"
  "${UAF}/SupportCard/SupportCard.cpp"
)
function(configure_uaf target)
  target_compile_features(${target} PRIVATE cxx_std_17)
  target_include_directories(${target} PRIVATE "${UAF}" "${UAF}/../monte-carlo-larc/External")
  if(MSVC)
    target_compile_options(${target} PRIVATE /utf-8 /Zc:__cplusplus)
  elseif(CMAKE_CXX_COMPILER_ID STREQUAL "GNU" AND CMAKE_CXX_COMPILER_VERSION VERSION_LESS 9)
    target_link_libraries(${target} PRIVATE stdc++fs)
  endif()
endfunction()

add_library(uaf_env SHARED Env.cpp "${UAF}/Search/UafTree.cpp" ${UAF_ENGINE_SOURCES})
configure_uaf(uaf_env)
target_compile_definitions(uaf_env PRIVATE UAF_TRAINING_LEGACY_INPUTS)
if(MSVC)
  set_target_properties(uaf_env PROPERTIES WINDOWS_EXPORT_ALL_SYMBOLS ON)
endif()

option(BUILD_DECISION_BENCH "Build the paired V1/V2 ONNX search benchmark" OFF)
if(BUILD_DECISION_BENCH)
  set(UMASHOW_ONNXRUNTIME_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../tmp/deps/onnxruntime-linux-x64-1.22.0"
      CACHE PATH "ONNX Runtime distribution with include and lib directories")
  find_library(ORT_LIBRARY NAMES onnxruntime PATHS "${UMASHOW_ONNXRUNTIME_ROOT}/lib" NO_DEFAULT_PATH)
  if(NOT ORT_LIBRARY OR NOT EXISTS "${UMASHOW_ONNXRUNTIME_ROOT}/include/onnxruntime_cxx_api.h")
    message(FATAL_ERROR "Set UMASHOW_ONNXRUNTIME_ROOT to the ONNX Runtime distribution")
  endif()
  find_package(Threads REQUIRED)
  add_executable(decision_bench decision_bench.cpp ${UAF_ENGINE_SOURCES}
    "${UAF}/../monte-carlo-larc/External/mathFunctions.cpp"
    "${UAF}/NeuralNet/Evaluator.cpp"
    "${UAF}/NeuralNet/Model_onnx.cpp"
    "${UAF}/Search/Search.cpp")
  configure_uaf(decision_bench)
  target_compile_definitions(decision_bench PRIVATE UAF_TRAINING_LEGACY_INPUTS)
  target_include_directories(decision_bench PRIVATE "${UMASHOW_ONNXRUNTIME_ROOT}/include")
  target_link_libraries(decision_bench PRIVATE Threads::Threads "${ORT_LIBRARY}")
  if(WIN32)
    add_custom_command(TARGET decision_bench POST_BUILD
      COMMAND ${CMAKE_COMMAND} -E copy_if_different
        "${UMASHOW_ONNXRUNTIME_ROOT}/lib/onnxruntime.dll" "$<TARGET_FILE_DIR:decision_bench>")
  endif()
endif()
