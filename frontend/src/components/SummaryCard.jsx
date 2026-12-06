import React from 'react';

const SummaryCard = ({ title, value, icon: Icon, trend }) => {
  return (
    <div className="bg-card rounded-xl border border-border p-5 flex items-center justify-between gap-3 transition-all duration-300 hover:shadow-md">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-muted-foreground mb-1 truncate">{title}</p>
        <h3 className="text-xl font-bold text-foreground whitespace-nowrap">{value}</h3>
        {trend && (
          <p className={`text-xs mt-1.5 font-bold ${trend.isPositive ? 'text-success' : 'text-danger'}`}>
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </p>
        )}
      </div>
      {Icon && (
        <div className="h-10 w-10 shrink-0 bg-primary/10 text-primary rounded-xl flex items-center justify-center border border-primary/10">
          <Icon size={20} />
        </div>
      )}
    </div>
  );
};

export default SummaryCard;
