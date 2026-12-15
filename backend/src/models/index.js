const { sequelize, Sequelize } = require('../config/database');

const User = require('./User');
const Role = require('./Role');
const UserRole = require('./UserRole');
const RefreshToken = require('./RefreshToken');
const PasswordResetToken = require('./PasswordResetToken');
const UserAddress = require('./UserAddress');
const UserPasskey = require('./UserPasskey');
const MfaBackupCode = require('./MfaBackupCode');
const TeamInvitation = require('./TeamInvitation');

const Product3D = require('./Product3D');
const Supply = require('./Supply');
const InventoryMovement = require('./InventoryMovement');

const QuoteRequest = require('./QuoteRequest');
const RequestAttachment = require('./RequestAttachment');
const Quote = require('./Quote');

const Order = require('./Order');
const OrderItem = require('./OrderItem');
const Payment = require('./Payment');

const SupplierInvoice = require('./SupplierInvoice');
const ExchangeRate = require('./ExchangeRate');
const Campaign = require('./Campaign');

const AiAgentLog = require('./AiAgentLog');
const N8nWebhookLog = require('./N8nWebhookLog');
const CustomerClaim = require('./CustomerClaim');
const LegalConsent = require('./LegalConsent');
const AccountDeletionRequest = require('./AccountDeletionRequest');

const WorkshopSetting = require('./WorkshopSetting');
const AuditLog = require('./AuditLog');
const KnowledgeChunk = require('./KnowledgeChunk');
const ProductReview = require('./ProductReview');
const ProductQuestion = require('./ProductQuestion');

// ============================================================================
// Asociaciones 3FN
// ============================================================================

// Usuarios, Roles, Sesiones y Seguridad
User.belongsToMany(Role, {
  through: UserRole,
  foreignKey: 'user_id',
  otherKey: 'role_id',
  as: 'roles',
});
Role.belongsToMany(User, {
  through: UserRole,
  foreignKey: 'role_id',
  otherKey: 'user_id',
  as: 'users',
});

User.hasMany(UserRole, { foreignKey: 'user_id', as: 'userRoles' });
UserRole.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
UserRole.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });
UserRole.belongsTo(User, { foreignKey: 'assigned_by', as: 'assignedByUser' });

User.hasMany(RefreshToken, { foreignKey: 'user_id', as: 'refreshTokens' });
RefreshToken.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
RefreshToken.belongsTo(RefreshToken, {
  foreignKey: 'replaced_by_token_id',
  as: 'replacedByToken',
});

User.hasMany(PasswordResetToken, {
  foreignKey: 'user_id',
  as: 'passwordResetTokens',
});
PasswordResetToken.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(UserAddress, { foreignKey: 'user_id', as: 'addresses' });
UserAddress.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(UserPasskey, { foreignKey: 'user_id', as: 'passkeys' });
UserPasskey.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(MfaBackupCode, { foreignKey: 'user_id', as: 'mfaBackupCodes' });
MfaBackupCode.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Role.hasMany(TeamInvitation, { foreignKey: 'role_id', as: 'invitations' });
TeamInvitation.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });
TeamInvitation.belongsTo(User, { foreignKey: 'invited_by', as: 'inviter' });

// Inventario y Kardex
Supply.hasMany(InventoryMovement, { foreignKey: 'supply_id', as: 'movements' });
InventoryMovement.belongsTo(Supply, { foreignKey: 'supply_id', as: 'supply' });
InventoryMovement.belongsTo(User, { foreignKey: 'actor_id', as: 'actor' });

// Cotizaciones
User.hasMany(QuoteRequest, { foreignKey: 'user_id', as: 'quoteRequests' });
QuoteRequest.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Product3D.hasMany(QuoteRequest, {
  foreignKey: 'base_product_id',
  as: 'quoteRequests',
});
QuoteRequest.belongsTo(Product3D, {
  foreignKey: 'base_product_id',
  as: 'baseProduct',
});

QuoteRequest.hasMany(RequestAttachment, {
  foreignKey: 'request_id',
  as: 'attachments',
});
RequestAttachment.belongsTo(QuoteRequest, {
  foreignKey: 'request_id',
  as: 'quoteRequest',
});

QuoteRequest.hasMany(Quote, { foreignKey: 'request_id', as: 'quotes' });
Quote.belongsTo(QuoteRequest, {
  foreignKey: 'request_id',
  as: 'quoteRequest',
});

Supply.hasMany(Quote, { foreignKey: 'supply_id', as: 'quotes' });
Quote.belongsTo(Supply, { foreignKey: 'supply_id', as: 'supply' });
Quote.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

// Órdenes, Ítems y Pagos
User.hasMany(Order, { foreignKey: 'user_id', as: 'orders' });
Order.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Quote.hasMany(Order, { foreignKey: 'quote_id', as: 'orders' });
Order.belongsTo(Quote, { foreignKey: 'quote_id', as: 'quote' });

Campaign.hasMany(Order, { foreignKey: 'campaign_id', as: 'orders' });
Order.belongsTo(Campaign, { foreignKey: 'campaign_id', as: 'campaign' });

Order.hasMany(OrderItem, { foreignKey: 'order_id', as: 'items' });
OrderItem.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });

Supply.hasMany(OrderItem, { foreignKey: 'supply_id', as: 'orderItems' });
OrderItem.belongsTo(Supply, { foreignKey: 'supply_id', as: 'supply' });

Product3D.hasMany(OrderItem, { foreignKey: 'product_3d_id', as: 'orderItems' });
OrderItem.belongsTo(Product3D, {
  foreignKey: 'product_3d_id',
  as: 'product3d',
});

Order.hasMany(Payment, { foreignKey: 'order_id', as: 'payments' });
Payment.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
Payment.belongsTo(User, { foreignKey: 'verified_by', as: 'verifier' });

// Facturas, Campañas y Auditoría / IA
SupplierInvoice.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
Campaign.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
Campaign.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

AiAgentLog.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
AuditLog.belongsTo(User, { foreignKey: 'actor_id', as: 'actor' });
WorkshopSetting.belongsTo(User, {
  foreignKey: 'updated_by',
  as: 'updatedByUser',
});

// Gobernanza y Reseñas / Q&A
User.hasMany(LegalConsent, { foreignKey: 'user_id', as: 'legalConsents' });
LegalConsent.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(AccountDeletionRequest, {
  foreignKey: 'user_id',
  as: 'deletionRequests',
});
AccountDeletionRequest.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Product3D.hasMany(ProductReview, { foreignKey: 'product_3d_id', as: 'reviews' });
Supply.hasMany(ProductReview, { foreignKey: 'supply_id', as: 'reviews' });
ProductReview.belongsTo(Product3D, {
  foreignKey: 'product_3d_id',
  as: 'product3d',
});
ProductReview.belongsTo(Supply, { foreignKey: 'supply_id', as: 'supply' });
ProductReview.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
ProductReview.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });

Product3D.hasMany(ProductQuestion, {
  foreignKey: 'product_3d_id',
  as: 'questions',
});
Supply.hasMany(ProductQuestion, { foreignKey: 'supply_id', as: 'questions' });
ProductQuestion.belongsTo(Product3D, {
  foreignKey: 'product_3d_id',
  as: 'product3d',
});
ProductQuestion.belongsTo(Supply, { foreignKey: 'supply_id', as: 'supply' });
ProductQuestion.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
ProductQuestion.belongsTo(User, {
  foreignKey: 'answered_by',
  as: 'answeredByUser',
});

module.exports = {
  sequelize,
  Sequelize,
  User,
  Role,
  UserRole,
  RefreshToken,
  PasswordResetToken,
  UserAddress,
  UserPasskey,
  MfaBackupCode,
  TeamInvitation,
  Product3D,
  Supply,
  InventoryMovement,
  QuoteRequest,
  RequestAttachment,
  Quote,
  Order,
  OrderItem,
  Payment,
  SupplierInvoice,
  ExchangeRate,
  Campaign,
  AiAgentLog,
  N8nWebhookLog,
  CustomerClaim,
  LegalConsent,
  AccountDeletionRequest,
  WorkshopSetting,
  AuditLog,
  KnowledgeChunk,
  ProductReview,
  ProductQuestion,
};
