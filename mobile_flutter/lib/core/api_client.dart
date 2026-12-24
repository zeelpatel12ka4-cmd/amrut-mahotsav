import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'config.dart';

class ApiFailure implements Exception {
  final int status;
  final String code;
  final String message;
  final String? messageGu;
  final Map<String, dynamic>? details;

  ApiFailure({
    required this.status,
    required this.code,
    required this.message,
    this.messageGu,
    this.details,
  });

  @override
  String toString() => message;
}

class StaffSession {
  final String accessToken;
  final String refreshToken;
  final String fullName;
  final String email;
  final String role;
  final String? counterId;
  final String? counterName;

  const StaffSession({
    required this.accessToken,
    required this.refreshToken,
    required this.fullName,
    required this.email,
    required this.role,
    this.counterId,
    this.counterName,
  });

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        'refreshToken': refreshToken,
        'fullName': fullName,
        'email': email,
        'role': role,
        'counterId': counterId,
        'counterName': counterName,
      };

  factory StaffSession.fromJson(Map<String, dynamic> j) => StaffSession(
        accessToken: j['accessToken'] as String,
        refreshToken: j['refreshToken'] as String,
        fullName: j['fullName'] as String,
        email: j['email'] as String,
        role: j['role'] as String,
        counterId: j['counterId'] as String?,
        counterName: j['counterName'] as String?,
      );
}

class ApiClient {
  static const _sessionKey = 'am_staff_session_v1';
  final FlutterSecureStorage _storage = const FlutterSecureStorage();
  late final Dio _dio;
  StaffSession? _session;
  StaffSession? get session => _session;

  ApiClient() {
    _dio = Dio(BaseOptions(
      baseUrl: AppConfig.apiBaseUrl,
      connectTimeout: const Duration(seconds: 12),
      receiveTimeout: const Duration(seconds: 20),
      headers: {'Content-Type': 'application/json'},
    ));

    _dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        final tok = _session?.accessToken;
        if (tok != null && tok.isNotEmpty) {
          options.headers['Authorization'] = 'Bearer $tok';
        }
        handler.next(options);
      },
    ));
  }

  Future<void> restoreSession() async {
    final raw = await _storage.read(key: _sessionKey);
    if (raw == null || raw.isEmpty) return;
    try {
      _session = StaffSession.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      await _storage.delete(key: _sessionKey);
    }
  }

  Future<void> _saveSession(StaffSession s) async {
    _session = s;
    await _storage.write(key: _sessionKey, value: jsonEncode(s.toJson()));
  }

  Future<void> logout() async {
    try {
      await _dio.post('/auth/logout');
    } catch (_) {}
    _session = null;
    await _storage.delete(key: _sessionKey);
  }

  Never _throwDioError(DioException e) {
    final data = e.response?.data;
    if (data is Map && data['error'] is Map) {
      final err = data['error'] as Map;
      throw ApiFailure(
        status: e.response?.statusCode ?? 0,
        code: (err['code'] ?? 'ERROR').toString(),
        message: (err['message'] ?? 'Request failed').toString(),
        messageGu: err['messageGu']?.toString(),
        details: err['details'] is Map ? Map<String, dynamic>.from(err['details'] as Map) : null,
      );
    }
    throw ApiFailure(
      status: e.response?.statusCode ?? 0,
      code: 'NETWORK_ERROR',
      message: 'Could not reach server. Check internet connection.',
      messageGu: 'સર્વર સાથે સંપર્ક થયો નથી. ઇન્ટરનેટ તપાસો.',
    );
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    try {
      final res = await _dio.get(path, queryParameters: query);
      return (res.data as Map)['data'];
    } on DioException catch (e) {
      if (e.response?.statusCode == 401 && await _tryRefresh()) {
        final retry = await _dio.get(path, queryParameters: query);
        return (retry.data as Map)['data'];
      }
      _throwDioError(e);
    }
  }

  Future<dynamic> post(String path, Map<String, dynamic> body, {String? idempotencyKey}) async {
    try {
      final res = await _dio.post(
        path,
        data: body,
        options: idempotencyKey != null ? Options(headers: {'Idempotency-Key': idempotencyKey}) : null,
      );
      return (res.data as Map)['data'];
    } on DioException catch (e) {
      if (e.response?.statusCode == 401 && !path.startsWith('/auth/') && await _tryRefresh()) {
        final retry = await _dio.post(path, data: body);
        return (retry.data as Map)['data'];
      }
      _throwDioError(e);
    }
  }

  Future<dynamic> put(String path, Map<String, dynamic> body, {String? idempotencyKey}) async {
    try {
      final res = await _dio.put(
        path,
        data: body,
        options: idempotencyKey != null ? Options(headers: {'Idempotency-Key': idempotencyKey}) : null,
      );
      return (res.data as Map)['data'];
    } on DioException catch (e) {
      if (e.response?.statusCode == 401 && !path.startsWith('/auth/') && await _tryRefresh()) {
        final retry = await _dio.put(path, data: body);
        return (retry.data as Map)['data'];
      }
      _throwDioError(e);
    }
  }

  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    try {
      final res = await _dio.patch(path, data: body);
      return (res.data as Map)['data'];
    } on DioException catch (e) {
      if (e.response?.statusCode == 401 && !path.startsWith('/auth/') && await _tryRefresh()) {
        final retry = await _dio.patch(path, data: body);
        return (retry.data as Map)['data'];
      }
      _throwDioError(e);
    }
  }

  Future<bool> _tryRefresh() async {
    final rt = _session?.refreshToken;
    if (rt == null || rt.isEmpty) return false;
    try {
      final res = await Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl)).post(
        '/auth/refresh',
        data: {'refreshToken': rt},
      );
      final d = (res.data as Map)['data'] as Map;
      await _saveSession(StaffSession(
        accessToken: d['accessToken'] as String,
        refreshToken: d['refreshToken'] as String,
        fullName: _session!.fullName,
        email: _session!.email,
        role: _session!.role,
        counterId: _session!.counterId,
        counterName: _session!.counterName,
      ));
      return true;
    } catch (_) {
      await logout();
      return false;
    }
  }

  Future<StaffSession> login(String email, String password) async {
    final data = await post('/auth/login', {'email': email, 'password': password}) as Map;
    final p = data['profile'] as Map;
    final c = p['assignedCounter'] as Map?;
    final s = StaffSession(
      accessToken: data['accessToken'] as String,
      refreshToken: data['refreshToken'] as String,
      fullName: p['fullName'].toString(),
      email: p['email'].toString(),
      role: p['role'].toString(),
      counterId: c?['id']?.toString(),
      counterName: c?['name']?.toString(),
    );
    await _saveSession(s);
    return s;
  }

  Future<List<int>> downloadBytes(String path, {Map<String, dynamic>? query}) async {
    final res = await _dio.get<List<int>>(
      path,
      queryParameters: query,
      options: Options(responseType: ResponseType.bytes),
    );
    return res.data ?? <int>[];
  }
}
